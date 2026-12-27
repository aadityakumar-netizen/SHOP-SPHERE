import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import Order from '../../models/Order.js';
import User from '../../models/User.js';
import UserInteraction from '../../models/UserInteraction.js';
import { RECOMMENDATION_CONFIG } from '../../config/recommendations.js';
import { buildTfIdfIndex, computeProductSimilarity } from './similarity.service.js';
import {
  buildDedupeKey,
  buildEligibleOrderFilter,
  buildUserBehaviourProfile,
  computeRecencyDecay,
  sanitizeSearchQuery,
} from './behaviour.service.js';
import {
  getCollaborativeScoresForSeeds,
  getFrequentlyBoughtTogetherScores,
} from './collaborative.service.js';
import {
  computePopularityMap,
  filterEligibleCandidates,
  rankHybridRecommendations,
  rankSimilarProducts,
} from './ranking.service.js';

/**
 * Opportunistic per-instance TTL micro-cache.
 *
 * IMPORTANT (Vercel Serverless):
 * This cache lives strictly in the current Node.js instance memory.
 * It is NOT shared or persistent across serverless instances.
 * Correctness never relies on it: authoritative User.personalizationEnabled
 * and User.personalizationClearedAt are always verified from MongoDB, and
 * every key is scoped to its exact actor to prevent cross-account leakage.
 */
class ScopedMicroCache {
  constructor(maxEntries = RECOMMENDATION_CONFIG.cache.maxEntries) {
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs) {
    if (!ttlMs || ttlMs <= 0) return;
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidatePrefix(prefix) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  clear() {
    this.store.clear();
  }
}

export const recommendationCache = new ScopedMicroCache();

const PRODUCT_PROJECTION =
  'name slug description category brand tags attributes pricePaise imageUrl stock isActive rating numReviews createdAt flashSale';

export function invalidateActorCache({ userId = null, guestId = null }) {
  if (userId) recommendationCache.invalidatePrefix(`u:${String(userId)}:`);
  if (guestId) recommendationCache.invalidatePrefix(`g:${String(guestId)}:`);
}

export function clearRecommendationCache() {
  recommendationCache.clear();
}

function clampLimit(rawLimit, fallback = RECOMMENDATION_CONFIG.bounds.defaultLimit) {
  const parsed = Number.parseInt(rawLimit, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(RECOMMENDATION_CONFIG.bounds.maxLimit, parsed);
}

function formatRecommendationItem(entry) {
  return {
    product: entry.product,
    score: entry.score,
    reasonCode: entry.reasonCode,
    reason: entry.reason,
  };
}

/**
 * Hydrate cached recommendation entries with live MongoDB Product documents so
 * price changes, stockouts, or product deactivations are reflected immediately.
 */
export async function hydrateLiveItems(items, includeUnavailable = false) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const ids = items
    .map((entry) => entry?.product?._id || entry?.productId)
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));
  if (ids.length === 0) return [];

  const liveProducts = await Product.find({
    _id: { $in: ids },
    isActive: true,
    ...(!includeUnavailable && { stock: { $gt: 0 } }),
  })
    .select(PRODUCT_PROJECTION)
    .lean();

  const liveById = new Map(liveProducts.map((p) => [String(p._id), p]));
  const hydrated = [];
  for (const entry of items) {
    const id = String(entry?.product?._id || entry?.productId || '');
    const live = liveById.get(id);
    if (!live) continue;
    hydrated.push({ ...entry, product: live });
  }
  return hydrated;
}

async function resolveProductByIdOrSlug(idOrSlug) {
  if (!idOrSlug || typeof idOrSlug !== 'string') return null;
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    return Product.findById(idOrSlug).select(PRODUCT_PROJECTION).lean();
  }
  return Product.findOne({ slug: idOrSlug.trim().toLowerCase() })
    .select(PRODUCT_PROJECTION)
    .lean();
}

async function loadBoundedCatalog(config = RECOMMENDATION_CONFIG) {
  const cacheKey = 'public:catalog';
  const cached = recommendationCache.get(cacheKey);
  if (cached) return cached;

  const products = await Product.find({ isActive: true })
    .select(PRODUCT_PROJECTION)
    .sort({ rating: -1, numReviews: -1, _id: 1 })
    .limit(config.bounds.maxCandidates)
    .lean();

  const productsById = new Map();
  for (const p of products) productsById.set(String(p._id), p);
  const tfidfIndex = buildTfIdfIndex(products);
  const bundle = { products, productsById, tfidfIndex };

  recommendationCache.set(cacheKey, bundle, config.cache.ttlMs);
  return bundle;
}

/**
 * Compute time-decayed trending engagement scores from recent legitimate Orders
 * and positive UserInteractions. Bounded and index-backed.
 */
async function computeTrendingSignals(days = RECOMMENDATION_CONFIG.trending.defaultDays, config = RECOMMENDATION_CONFIG) {
  const safeDays = Math.max(1, Math.min(config.trending.maxDays, Number.parseInt(days, 10) || config.trending.defaultDays));
  const cacheKey = `public:trending:${safeDays}`;
  const cached = recommendationCache.get(cacheKey);
  if (cached) return cached;

  const since = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
  const now = new Date();
  const halfLife = config.recency.trendingHalfLifeDays;

  const [interactionRows, orderRows] = await Promise.all([
    UserInteraction.find({
      eventType: { $in: ['view', 'add_to_cart'] },
      product: { $ne: null },
      createdAt: { $gte: since },
    })
      .select('user guestId eventType product createdAt')
      .sort({ createdAt: -1 })
      .limit(config.trending.maxInteractionsScanned)
      .lean(),
    Order.find(buildEligibleOrderFilter({ createdAt: { $gte: since } }))
      .select('orderItems.product orderItems.quantity createdAt')
      .sort({ createdAt: -1 })
      .limit(config.trending.maxOrdersScanned)
      .lean(),
  ]);

  const rawScores = new Map();
  let signalCount = 0;

  // Count at most one contribution per (actor, eventType, product) inside the window
  // so repeated page views or refreshes cannot artificially inflate trending rank.
  const seenTrendingActorProduct = new Set();
  for (const row of interactionRows) {
    const base = config.weights[row.eventType] || 0;
    if (base <= 0 || !row.product) continue;
    const actor = row.user ? `u:${row.user}` : row.guestId ? `g:${row.guestId}` : 'anon';
    const id = String(row.product);
    const dedupe = `${actor}:${row.eventType}:${id}`;
    if (seenTrendingActorProduct.has(dedupe)) continue;
    seenTrendingActorProduct.add(dedupe);
    const decay = computeRecencyDecay(row.createdAt, now, halfLife);
    rawScores.set(id, (rawScores.get(id) || 0) + base * decay);
    signalCount += 1;
  }

  for (const order of orderRows) {
    const decay = computeRecencyDecay(order.createdAt, now, halfLife);
    for (const item of order.orderItems || []) {
      if (!item?.product) continue;
      const qtyFactor = Math.min(3, Math.max(1, Number(item.quantity) || 1));
      const id = String(item.product);
      rawScores.set(id, (rawScores.get(id) || 0) + config.weights.purchase * qtyFactor * decay);
      signalCount += 1;
    }
  }

  const result = {
    rawScores,
    signalCount,
    hasSufficientData: signalCount >= config.trending.minSignalsForTrending,
    windowDays: safeDays,
  };
  recommendationCache.set(cacheKey, result, config.cache.ttlMs);
  return result;
}

/**
 * Authoritative preference read directly from MongoDB so a cleared history or
 * opt-out is immediately respected across every serverless instance.
 */
async function loadAuthoritativeUserState(user) {
  if (!user?._id) return null;
  return User.findById(user._id)
    .select('personalizationEnabled personalizationClearedAt isActive')
    .lean();
}

async function loadActorHistory({ userState, guestId, config = RECOMMENDATION_CONFIG }) {
  const since = new Date(Date.now() - config.bounds.retentionDays * 24 * 60 * 60 * 1000);

  if (userState?._id) {
    const cutoff =
      userState.personalizationClearedAt && userState.personalizationClearedAt > since
        ? userState.personalizationClearedAt
        : since;

    const [interactions, orders] = await Promise.all([
      UserInteraction.find({
        user: userState._id,
        createdAt: { $gt: cutoff },
      })
        .select('eventType product category searchQuery createdAt')
        .sort({ createdAt: -1 })
        .limit(config.bounds.maxUserInteractions)
        .lean(),
      Order.find(
        buildEligibleOrderFilter({
          user: userState._id,
          createdAt: { $gt: cutoff },
        })
      )
        .select('orderItems.product orderItems.quantity paymentMethod paymentStatus orderStatus createdAt')
        .sort({ createdAt: -1 })
        .limit(config.bounds.maxUserOrders)
        .lean(),
    ]);

    return { interactions, orders };
  }

  if (guestId) {
    const interactions = await UserInteraction.find({
      guestId,
      createdAt: { $gte: since },
    })
      .select('eventType product category searchQuery createdAt')
      .sort({ createdAt: -1 })
      .limit(config.bounds.maxUserInteractions)
      .lean();
    return { interactions, orders: [] };
  }

  return { interactions: [], orders: [] };
}

export async function getPersonalizedRecommendations({
  user = null,
  guestId = null,
  limit = RECOMMENDATION_CONFIG.bounds.defaultLimit,
  excludeIds = [],
  context = 'home',
  config = RECOMMENDATION_CONFIG,
} = {}) {
  const safeLimit = clampLimit(limit);
  const excludeSet = new Set(
    (Array.isArray(excludeIds) ? excludeIds : [])
      .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
      .map(String)
  );

  const userState = user ? await loadAuthoritativeUserState(user) : null;
  const personalizationDisabled = Boolean(userState && userState.personalizationEnabled === false);
  const clearedStamp = userState?.personalizationClearedAt
    ? new Date(userState.personalizationClearedAt).getTime()
    : 0;

  const actorScope = userState?._id
    ? `u:${userState._id}:${personalizationDisabled ? 'off' : 'on'}:${clearedStamp}`
    : guestId
    ? `g:${guestId}`
    : 'public';

  const excludeKey = Array.from(excludeSet).sort().join(',');
  const cacheKey = `${actorScope}:personalized:${context}:${safeLimit}:${excludeKey}`;
  const cached = recommendationCache.get(cacheKey);
  if (cached) {
    return { ...cached, items: await hydrateLiveItems(cached.items) };
  }

  const [catalog, trending] = await Promise.all([
    loadBoundedCatalog(config),
    computeTrendingSignals(config.trending.defaultDays, config),
  ]);

  if (catalog.products.length === 0) {
    return {
      items: [],
      personalized: false,
      personalizationEnabled: !personalizationDisabled,
      basis: 'empty_catalog',
      signalCount: 0,
    };
  }

  let profile = null;
  let collabScores = new Map();
  let collabBasisByProduct = new Map();
  let signalCount = 0;

  if (!personalizationDisabled && (userState?._id || guestId)) {
    const history = await loadActorHistory({ userState, guestId, config });
    signalCount = history.interactions.length + history.orders.length;

    if (signalCount > 0) {
      profile = buildUserBehaviourProfile({
        interactions: history.interactions,
        orders: history.orders,
        productsById: catalog.productsById,
        tfidfIndex: catalog.tfidfIndex,
        now: new Date(),
        config,
      });

      if (profile.seedProductIds.length > 0) {
        const collab = await getCollaborativeScoresForSeeds(profile.seedProductIds, {
          excludeIds: excludeSet,
          config,
        });
        collabScores = collab.scores;
        collabBasisByProduct = collab.basisByProduct;
      }
    }
  }

  const ranked = rankHybridRecommendations({
    products: catalog.products,
    profile,
    tfidfIndex: catalog.tfidfIndex,
    collabScores,
    collabBasisByProduct,
    trendingRawScores: trending.hasSufficientData ? trending.rawScores : new Map(),
    excludeIds: excludeSet,
    context,
    limit: safeLimit,
    config,
  });

  const isPersonalized = Boolean(profile?.hasSignal) && !personalizationDisabled;
  const basis = personalizationDisabled
    ? 'personalization_disabled'
    : isPersonalized
    ? collabScores.size > 0
      ? 'hybrid'
      : 'content_behaviour'
    : trending.hasSufficientData
    ? 'trending_cold_start'
    : 'popular_cold_start';

  const result = {
    items: ranked.map(formatRecommendationItem),
    personalized: isPersonalized,
    personalizationEnabled: !personalizationDisabled,
    basis,
    signalCount,
  };

  recommendationCache.set(
    cacheKey,
    result,
    isPersonalized ? config.cache.personalizedTtlMs : config.cache.ttlMs
  );
  return result;
}

export async function getSimilarProducts(
  productIdOrSlug,
  { limit = 6, config = RECOMMENDATION_CONFIG } = {}
) {
  const safeLimit = clampLimit(limit, 6);
  const target = await resolveProductByIdOrSlug(productIdOrSlug);
  if (!target) {
    return { notFound: true, items: [] };
  }

  const cacheKey = `public:similar:${target._id}:${safeLimit}`;
  const cached = recommendationCache.get(cacheKey);
  if (cached) {
    return { ...cached, items: await hydrateLiveItems(cached.items) };
  }

  const catalog = await loadBoundedCatalog(config);
  const targetId = String(target._id);
  let effectiveIndex = catalog.tfidfIndex;
  if (!catalog.productsById.has(targetId)) {
    effectiveIndex = buildTfIdfIndex([target, ...catalog.products]);
  }

  const ranked = rankSimilarProducts({
    targetProduct: target,
    products: catalog.products,
    tfidfIndex: effectiveIndex,
    limit: safeLimit,
    config,
  });

  const result = {
    notFound: false,
    anchorProductId: targetId,
    items: ranked.map(formatRecommendationItem),
    basis: 'content_similarity',
  };
  recommendationCache.set(cacheKey, result, config.cache.ttlMs);
  return result;
}

export async function getFrequentlyBoughtTogether(
  productIdOrSlug,
  { limit = 4, config = RECOMMENDATION_CONFIG } = {}
) {
  const safeLimit = clampLimit(limit, 4);
  const target = await resolveProductByIdOrSlug(productIdOrSlug);
  if (!target) {
    return { notFound: true, items: [], basis: 'none' };
  }

  const targetId = String(target._id);
  const cacheKey = `public:fbt:${targetId}:${safeLimit}`;
  const cached = recommendationCache.get(cacheKey);
  if (cached) {
    return { ...cached, items: await hydrateLiveItems(cached.items) };
  }

  const [catalog, collab] = await Promise.all([
    loadBoundedCatalog(config),
    getFrequentlyBoughtTogetherScores(target._id, config),
  ]);

  const excludeSet = new Set([targetId]);
  const eligible = filterEligibleCandidates(catalog.products, excludeSet);

  let items = [];
  let basis = collab.basis;

  if (collab.scores.size > 0) {
    const scored = eligible
      .filter((p) => collab.scores.has(String(p._id)))
      .map((product) => {
        const id = String(product._id);
        return {
          product,
          score: Number(collab.scores.get(id).toFixed(6)),
          reasonCode: collab.basis === 'co_purchase' ? 'frequently_bought_together' : 'co_interaction',
          reason:
            collab.basis === 'co_purchase'
              ? 'Frequently purchased together'
              : 'Often explored together',
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.product.rating || 0) - (a.product.rating || 0) ||
          String(a.product._id).localeCompare(String(b.product._id))
      );
    items = scored.slice(0, safeLimit);
  }

  // Truthful fallback: never label fallback items as "frequently purchased together"
  if (items.length === 0) {
    basis = 'related_fallback';
    const targetCat = String(target.category || '').trim().toLowerCase();
    const popularityMap = computePopularityMap(eligible);

    const scoredFallback = eligible
      .map((product) => {
        const sim = computeProductSimilarity(target, product, catalog.tfidfIndex, config);
        const isComplementary = String(product.category || '').trim().toLowerCase() !== targetCat;
        const pop = popularityMap.get(String(product._id)) || 0;
        const score = Number(
          (0.45 * sim.score + 0.35 * pop + (isComplementary ? 0.2 : 0)).toFixed(6)
        );
        return {
          product,
          score,
          reasonCode: 'related_suggestion',
          reason: isComplementary ? 'Complementary category pick' : 'Related product you may like',
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.product.rating || 0) - (a.product.rating || 0) ||
          String(a.product._id).localeCompare(String(b.product._id))
      );
    items = scoredFallback.slice(0, safeLimit);
  }

  const result = {
    notFound: false,
    anchorProductId: targetId,
    items,
    basis,
    supportCount: collab.supportCount,
  };
  recommendationCache.set(cacheKey, result, config.cache.ttlMs);
  return result;
}

export async function getTrendingProducts({
  limit = RECOMMENDATION_CONFIG.bounds.defaultLimit,
  days = RECOMMENDATION_CONFIG.trending.defaultDays,
  config = RECOMMENDATION_CONFIG,
} = {}) {
  const safeLimit = clampLimit(limit);
  const [catalog, trending] = await Promise.all([
    loadBoundedCatalog(config),
    computeTrendingSignals(days, config),
  ]);

  const eligible = filterEligibleCandidates(catalog.products);
  if (eligible.length === 0) {
    return { items: [], basis: 'empty_catalog', windowDays: trending.windowDays };
  }

  const basis = trending.hasSufficientData ? 'trending_engagement' : 'popular_fallback';
  const popMap = computePopularityMap(
    eligible,
    trending.hasSufficientData ? trending.rawScores : new Map()
  );

  const scored = eligible
    .map((product) => {
      const id = String(product._id);
      const engagement = trending.hasSufficientData ? trending.rawScores.get(id) || 0 : 0;
      const score = Number((popMap.get(id) || 0).toFixed(6));
      return {
        product,
        score,
        engagementScore: Number(engagement.toFixed(2)),
        reasonCode: trending.hasSufficientData ? 'trending' : 'popular_fallback',
        reason: trending.hasSufficientData ? 'Trending now' : 'Top-rated pick',
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.product.rating || 0) - (a.product.rating || 0) ||
        (b.product.numReviews || 0) - (a.product.numReviews || 0) ||
        String(a.product._id).localeCompare(String(b.product._id))
    );

  return {
    items: scored.slice(0, safeLimit),
    basis,
    windowDays: trending.windowDays,
    signalCount: trending.signalCount,
  };
}

export async function getRecentlyViewed({
  user = null,
  guestId = null,
  limit = RECOMMENDATION_CONFIG.bounds.defaultLimit,
  config = RECOMMENDATION_CONFIG,
} = {}) {
  const safeLimit = clampLimit(limit);
  const userState = user ? await loadAuthoritativeUserState(user) : null;

  if (userState && userState.personalizationEnabled === false) {
    return { items: [], personalizationEnabled: false };
  }
  if (!userState?._id && !guestId) {
    return { items: [], personalizationEnabled: true };
  }

  const since = new Date(Date.now() - config.bounds.retentionDays * 24 * 60 * 60 * 1000);
  const query = userState?._id
    ? {
        user: userState._id,
        eventType: 'view',
        product: { $ne: null },
        createdAt: {
          $gt:
            userState.personalizationClearedAt && userState.personalizationClearedAt > since
              ? userState.personalizationClearedAt
              : since,
        },
      }
    : {
        guestId,
        eventType: 'view',
        product: { $ne: null },
        createdAt: { $gte: since },
      };

  // Single aggregation for deduplicated chronological product IDs (no N+1)
  const rows = await UserInteraction.aggregate([
    { $match: query },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$product',
        viewedAt: { $first: '$createdAt' },
      },
    },
    { $sort: { viewedAt: -1 } },
    { $limit: safeLimit * 2 },
  ]);

  if (rows.length === 0) {
    return { items: [], personalizationEnabled: true };
  }

  const ids = rows.map((r) => r._id);
  const products = await Product.find({ _id: { $in: ids }, isActive: true })
    .select(PRODUCT_PROJECTION)
    .lean();

  const productMap = new Map();
  for (const p of products) productMap.set(String(p._id), p);

  const items = [];
  for (const row of rows) {
    const product = productMap.get(String(row._id));
    if (!product) continue;
    items.push({
      product,
      viewedAt: row.viewedAt,
      reasonCode: 'recently_viewed',
      reason: 'Recently viewed',
    });
    if (items.length >= safeLimit) break;
  }

  return { items, personalizationEnabled: true };
}

export async function recordInteraction({
  user = null,
  guestId = null,
  eventType,
  productId = null,
  category = '',
  searchQuery = '',
  config = RECOMMENDATION_CONFIG,
} = {}) {
  const eventTimestamp = new Date();
  if (user?._id) {
    const userState = await loadAuthoritativeUserState(user);
    if (!userState || userState.isActive === false) {
      return { recorded: false, reason: 'inactive_user' };
    }
    if (userState.personalizationEnabled === false) {
      return { recorded: false, reason: 'personalization_disabled' };
    }
    if (
      userState.personalizationClearedAt &&
      userState.personalizationClearedAt >= eventTimestamp
    ) {
      return { recorded: false, reason: 'history_cleared' };
    }
  }

  if (!user?._id && !guestId) {
    return { recorded: false, reason: 'missing_actor' };
  }

  let resolvedProductId = null;
  let resolvedCategory = String(category || '').trim().slice(0, config.bounds.maxCategoryLength);
  let normalizedQuery = '';

  if (eventType === 'search') {
    normalizedQuery = sanitizeSearchQuery(searchQuery, config.bounds.maxSearchLength);
    if (!normalizedQuery || normalizedQuery.length < 2) {
      return { recorded: false, reason: 'empty_query' };
    }
  } else {
    if (!productId || !mongoose.Types.ObjectId.isValid(String(productId))) {
      return { recorded: false, reason: 'invalid_product', statusCode: 400 };
    }
    const product = await Product.findById(productId)
      .select('_id category isActive')
      .lean();
    if (!product || !product.isActive) {
      return { recorded: false, reason: 'product_not_found', statusCode: 404 };
    }
    resolvedProductId = product._id;
    resolvedCategory = String(product.category || '').trim().slice(0, config.bounds.maxCategoryLength);
  }

  const actorKey = user?._id ? `u:${user._id}` : `g:${guestId}`;
  const dedupeKey = buildDedupeKey({
    actorKey,
    eventType,
    productId: resolvedProductId ? String(resolvedProductId) : '',
    searchQuery: normalizedQuery,
    now: Date.now(),
    config,
  });

  try {
    const created = await UserInteraction.create({
      user: user?._id || null,
      guestId: user?._id ? null : guestId,
      eventType,
      product: resolvedProductId,
      category: resolvedCategory,
      searchQuery: normalizedQuery,
      dedupeKey,
      createdAt: eventTimestamp,
    });
    // Re-check authoritative user state in case opt-out or clearHistory raced during insert
    if (user?._id) {
      const latestState = await loadAuthoritativeUserState(user);
      const disabledNow = latestState && latestState.personalizationEnabled === false;
      const clearedAfterStart =
        latestState?.personalizationClearedAt &&
        latestState.personalizationClearedAt >= eventTimestamp;
      if (disabledNow || clearedAfterStart) {
        await UserInteraction.deleteOne({ _id: created._id });
        invalidateActorCache({ userId: user._id });
        return {
          recorded: false,
          reason: disabledNow ? 'personalization_disabled' : 'history_cleared',
        };
      }
    }
    invalidateActorCache({ userId: user?._id, guestId: user?._id ? null : guestId });
    return { recorded: true, deduplicated: false };
  } catch (err) {
    // Atomic duplicate suppression via unique index on dedupeKey
    if (err?.code === 11000) {
      return { recorded: false, deduplicated: true };
    }
    throw err;
  }
}

export async function clearHistory({ user = null, guestId = null } = {}) {
  if (user?._id) {
    const clearedAt = new Date();
    const [deleteResult] = await Promise.all([
      UserInteraction.deleteMany({ user: user._id }),
      User.findByIdAndUpdate(user._id, {
        $set: { personalizationClearedAt: clearedAt },
      }),
    ]);
    invalidateActorCache({ userId: user._id });
    return { deletedCount: deleteResult.deletedCount || 0, clearedAt };
  }

  if (guestId) {
    const deleteResult = await UserInteraction.deleteMany({ guestId });
    invalidateActorCache({ guestId });
    return { deletedCount: deleteResult.deletedCount || 0, clearedAt: new Date() };
  }

  return { deletedCount: 0, clearedAt: null };
}

export async function getPreferences(user) {
  const userState = await loadAuthoritativeUserState(user);
  return {
    personalizationEnabled: userState ? userState.personalizationEnabled !== false : true,
    personalizationClearedAt: userState?.personalizationClearedAt || null,
  };
}

export async function updatePreferences(user, { personalizationEnabled }) {
  const updated = await User.findByIdAndUpdate(
    user._id,
    { $set: { personalizationEnabled: Boolean(personalizationEnabled) } },
    { new: true }
  )
    .select('personalizationEnabled personalizationClearedAt')
    .lean();

  // Immediately invalidate cached personalized results for this user on this instance
  invalidateActorCache({ userId: user._id });

  return {
    personalizationEnabled: updated ? updated.personalizationEnabled !== false : Boolean(personalizationEnabled),
    personalizationClearedAt: updated?.personalizationClearedAt || null,
  };
}

export default {
  recommendationCache,
  invalidateActorCache,
  clearRecommendationCache,
  getPersonalizedRecommendations,
  getSimilarProducts,
  getFrequentlyBoughtTogether,
  getTrendingProducts,
  getRecentlyViewed,
  recordInteraction,
  clearHistory,
  getPreferences,
  updatePreferences,
};
