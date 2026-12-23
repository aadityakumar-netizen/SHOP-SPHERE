import mongoose from 'mongoose';
import Order from '../../models/Order.js';
import UserInteraction from '../../models/UserInteraction.js';
import { RECOMMENDATION_CONFIG } from '../../config/recommendations.js';
import { buildEligibleOrderFilter } from './behaviour.service.js';

export function computeItemCoOccurrence(
  anchorId,
  baskets,
  { minSupport = 2, minCoOccurrence = 2 } = {}
) {
  const target = String(anchorId || '');
  const scores = new Map();
  const counts = new Map();
  if (!target || !Array.isArray(baskets) || baskets.length === 0) {
    return { scores, counts, anchorSupport: 0 };
  }

  const itemSupport = new Map();
  const coCounts = new Map();
  let anchorSupport = 0;

  for (const basket of baskets) {
    const items = basket instanceof Set ? basket : new Set(basket);
    for (const rawId of items) {
      const id = String(rawId);
      itemSupport.set(id, (itemSupport.get(id) || 0) + 1);
    }
    if (!items.has(target)) continue;
    anchorSupport += 1;
    for (const rawId of items) {
      const id = String(rawId);
      if (id === target) continue;
      coCounts.set(id, (coCounts.get(id) || 0) + 1);
    }
  }

  if (anchorSupport < minSupport) {
    return { scores, counts, anchorSupport };
  }

  for (const [candidateId, together] of coCounts.entries()) {
    if (together < minCoOccurrence) continue;
    const candidateSupport = itemSupport.get(candidateId) || 1;
    const cosine = together / Math.sqrt(anchorSupport * candidateSupport);
    if (Number.isFinite(cosine) && cosine > 0) {
      scores.set(candidateId, Math.max(0, Math.min(1, cosine)));
      counts.set(candidateId, together);
    }
  }

  return { scores, counts, anchorSupport };
}

async function loadOrderBasketsForProduct(anchorObjectId, config) {
  const lookbackDate = new Date(
    Date.now() - config.collaborative.lookbackDays * 24 * 60 * 60 * 1000
  );

  const rows = await Order.aggregate([
    {
      $match: buildEligibleOrderFilter({
        createdAt: { $gte: lookbackDate },
        'orderItems.product': anchorObjectId,
      }),
    },
    { $sort: { createdAt: -1 } },
    { $limit: config.collaborative.maxOrdersScanned },
    { $project: { user: 1, 'orderItems.product': 1 } },
    { $unwind: '$orderItems' },
    {
      $group: {
        _id: '$user',
        products: { $addToSet: '$orderItems.product' },
      },
    },
  ]);

  return rows.map((row) => new Set(row.products.map((p) => String(p))));
}

async function loadInteractionBasketsForProduct(anchorObjectId, config) {
  const lookbackDate = new Date(
    Date.now() - config.bounds.retentionDays * 24 * 60 * 60 * 1000
  );

  const anchorActors = await UserInteraction.aggregate([
    {
      $match: {
        product: anchorObjectId,
        eventType: { $in: ['view', 'add_to_cart'] },
        createdAt: { $gte: lookbackDate },
      },
    },
    { $sort: { createdAt: -1 } },
    { $limit: config.collaborative.maxInteractionsScanned },
    {
      $group: {
        _id: {
          $cond: [
            { $ne: ['$user', null] },
            { $concat: ['u:', { $toString: '$user' }] },
            { $concat: ['g:', '$guestId'] },
          ],
        },
        user: { $first: '$user' },
        guestId: { $first: '$guestId' },
      },
    },
    { $limit: 250 },
  ]);

  if (anchorActors.length < config.collaborative.minInteractionActors) {
    return [];
  }

  const userIds = anchorActors.filter((a) => a.user).map((a) => a.user);
  const guestIds = anchorActors.filter((a) => !a.user && a.guestId).map((a) => a.guestId);
  const actorOr = [];
  if (userIds.length > 0) actorOr.push({ user: { $in: userIds } });
  if (guestIds.length > 0) actorOr.push({ guestId: { $in: guestIds } });
  if (actorOr.length === 0) return [];

  const rows = await UserInteraction.aggregate([
    {
      $match: {
        $or: actorOr,
        eventType: { $in: ['view', 'add_to_cart'] },
        product: { $ne: null },
        createdAt: { $gte: lookbackDate },
      },
    },
    { $sort: { createdAt: -1 } },
    { $limit: config.collaborative.maxInteractionsScanned },
    {
      $group: {
        _id: {
          $cond: [
            { $ne: ['$user', null] },
            { $concat: ['u:', { $toString: '$user' }] },
            { $concat: ['g:', '$guestId'] },
          ],
        },
        products: { $addToSet: '$product' },
      },
    },
  ]);

  return rows.map((row) => new Set(row.products.map((p) => String(p))));
}

export async function getFrequentlyBoughtTogetherScores(
  targetProductId,
  config = RECOMMENDATION_CONFIG
) {
  if (!mongoose.Types.ObjectId.isValid(String(targetProductId))) {
    return { scores: new Map(), counts: new Map(), basis: 'none', supportCount: 0 };
  }

  const anchorObjectId = new mongoose.Types.ObjectId(String(targetProductId));
  const anchorStr = String(anchorObjectId);

  const orderBaskets = await loadOrderBasketsForProduct(anchorObjectId, config);
  const orderCo = computeItemCoOccurrence(anchorStr, orderBaskets, {
    minSupport: config.collaborative.minOrderSupport,
    minCoOccurrence: config.collaborative.minOrderCoOccurrence,
  });

  if (orderCo.scores.size > 0) {
    return {
      scores: orderCo.scores,
      counts: orderCo.counts,
      basis: 'co_purchase',
      supportCount: orderCo.anchorSupport,
    };
  }

  const interactionBaskets = await loadInteractionBasketsForProduct(anchorObjectId, config);
  const interactionCo = computeItemCoOccurrence(anchorStr, interactionBaskets, {
    minSupport: config.collaborative.minInteractionActors,
    minCoOccurrence: config.collaborative.minInteractionCoOccurrence,
  });

  if (interactionCo.scores.size > 0) {
    return {
      scores: interactionCo.scores,
      counts: interactionCo.counts,
      basis: 'co_interaction',
      supportCount: interactionCo.anchorSupport,
    };
  }

  return { scores: new Map(), counts: new Map(), basis: 'none', supportCount: 0 };
}

export async function getCollaborativeScoresForSeeds(
  seedProductIds = [],
  { excludeIds = new Set(), config = RECOMMENDATION_CONFIG } = {}
) {
  const validSeeds = seedProductIds
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .slice(0, 5)
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  const aggregatedScores = new Map();
  const basisByProduct = new Map();
  if (validSeeds.length === 0) {
    return { scores: aggregatedScores, basisByProduct };
  }

  const lookbackDate = new Date(
    Date.now() - config.collaborative.lookbackDays * 24 * 60 * 60 * 1000
  );

  const orderRows = await Order.aggregate([
    {
      $match: buildEligibleOrderFilter({
        createdAt: { $gte: lookbackDate },
        'orderItems.product': { $in: validSeeds },
      }),
    },
    { $sort: { createdAt: -1 } },
    { $limit: config.collaborative.maxOrdersScanned },
    { $project: { user: 1, 'orderItems.product': 1 } },
    { $unwind: '$orderItems' },
    {
      $group: {
        _id: '$user',
        products: { $addToSet: '$orderItems.product' },
      },
    },
  ]);

  const orderBaskets = orderRows.map((row) => new Set(row.products.map((p) => String(p))));

  for (const seedId of validSeeds) {
    const co = computeItemCoOccurrence(String(seedId), orderBaskets, {
      minSupport: config.collaborative.minOrderSupport,
      minCoOccurrence: config.collaborative.minOrderCoOccurrence,
    });
    for (const [candidateId, score] of co.scores.entries()) {
      if (excludeIds.has(candidateId)) continue;
      if (score > (aggregatedScores.get(candidateId) || 0)) {
        aggregatedScores.set(candidateId, score);
        basisByProduct.set(candidateId, 'co_purchase');
      }
    }
  }

  return { scores: aggregatedScores, basisByProduct };
}

export default {
  computeItemCoOccurrence,
  getFrequentlyBoughtTogetherScores,
  getCollaborativeScoresForSeeds,
};
