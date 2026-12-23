import { RECOMMENDATION_CONFIG } from '../../config/recommendations.js';
import { normalizeVector, tokenize } from './similarity.service.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Single source of truth for orders eligible as legitimate purchase signals.
 *
 * Included:
 * - Valid Razorpay orders that are PAID and NOT cancelled.
 * - Valid COD orders that are NOT cancelled and NOT marked failed.
 *
 * Excluded:
 * - Cancelled orders, failed payments, unpaid Razorpay orders, and demo transactions.
 */
export function buildEligibleOrderFilter(extraMatch = {}) {
  return {
    ...extraMatch,
    orderStatus: { $ne: 'cancelled' },
    paymentStatus: { $ne: 'failed' },
    $or: [
      { paymentMethod: 'cod' },
      { paymentMethod: 'razorpay', paymentStatus: 'paid' },
    ],
  };
}

export function isEligibleOrder(order) {
  if (!order || typeof order !== 'object') return false;
  if (order.orderStatus === 'cancelled') return false;
  if (order.paymentStatus === 'failed') return false;
  if (order.paymentMethod === 'cod') return true;
  if (order.paymentMethod === 'razorpay' && order.paymentStatus === 'paid') return true;
  return false;
}

export function computeRecencyDecay(
  eventDate,
  now = new Date(),
  halfLifeDays = RECOMMENDATION_CONFIG.recency.halfLifeDays
) {
  if (!eventDate) return 0;
  const eventMs = eventDate instanceof Date ? eventDate.getTime() : new Date(eventDate).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(eventMs) || !Number.isFinite(nowMs)) return 0;
  if (eventMs >= nowMs) return 1;

  const safeHalfLife = halfLifeDays > 0 ? halfLifeDays : 14;
  const ageDays = (nowMs - eventMs) / MS_PER_DAY;
  const lambda = Math.LN2 / safeHalfLife;
  const decay = Math.exp(-lambda * ageDays);
  return Number.isFinite(decay) ? Math.max(0, Math.min(1, decay)) : 0;
}

export function sanitizeSearchQuery(raw, maxLength = RECOMMENDATION_CONFIG.bounds.maxSearchLength) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ')
    .replace(/\d{6,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function buildDedupeKey({
  actorKey,
  eventType,
  productId = '',
  searchQuery = '',
  now = Date.now(),
  config = RECOMMENDATION_CONFIG,
}) {
  const windowMs = config.dedupeWindowMs[eventType] || 5 * 60 * 1000;
  const bucket = Math.floor(now / windowMs);
  const target = eventType === 'search' ? searchQuery.slice(0, 60) : String(productId);
  return `${actorKey}:${eventType}:${target}:${bucket}`;
}

export function buildUserBehaviourProfile({
  interactions = [],
  orders = [],
  productsById = new Map(),
  tfidfIndex = null,
  now = new Date(),
  config = RECOMMENDATION_CONFIG,
}) {
  const weights = config.weights;
  const halfLifeDays = config.recency.halfLifeDays;

  const categoryScores = new Map();
  const categoryRecency = new Map();
  const productAffinity = new Map();
  const productRecency = new Map();
  const termAccumulator = new Map();
  const interactedIds = new Set();
  const purchasedIds = new Set();
  const cartRemovedIds = new Set();

  let weightedLogPriceSum = 0;
  let priceWeightTotal = 0;
  let totalSignalStrength = 0;
  let hasViewSignal = false;
  let hasCartSignal = false;
  let hasPurchaseSignal = false;
  let hasSearchSignal = false;

  const addProductSignal = (productId, baseWeight, decay, eventDate, sourceType) => {
    const id = String(productId || '');
    if (!id) return;
    const effective = baseWeight * decay;
    if (effective === 0 || !Number.isFinite(effective)) return;

    const product = productsById.get(id);
    const ts = eventDate ? new Date(eventDate).getTime() : 0;

    productAffinity.set(id, (productAffinity.get(id) || 0) + effective);
    if (effective > 0) {
      totalSignalStrength += effective;
      interactedIds.add(id);
      if (ts > (productRecency.get(id) || 0)) productRecency.set(id, ts);
      if (sourceType === 'view') hasViewSignal = true;
      if (sourceType === 'add_to_cart') hasCartSignal = true;
      if (sourceType === 'purchase') {
        hasPurchaseSignal = true;
        purchasedIds.add(id);
      }
    }

    if (product) {
      const cat = String(product.category || '').trim().toLowerCase();
      if (cat) {
        categoryScores.set(cat, (categoryScores.get(cat) || 0) + effective);
        if (effective > 0 && ts > (categoryRecency.get(cat) || 0)) {
          categoryRecency.set(cat, ts);
        }
      }
      if (effective > 0 && Number.isFinite(product.pricePaise) && product.pricePaise > 0) {
        weightedLogPriceSum += Math.log(product.pricePaise) * effective;
        priceWeightTotal += effective;
      }
      const vec = tfidfIndex?.vectors?.get(id);
      if (vec) {
        for (const [term, weight] of vec.entries()) {
          termAccumulator.set(term, (termAccumulator.get(term) || 0) + weight * effective);
        }
      }
    }
  };

  for (const event of interactions) {
    if (!event || !event.eventType || event.eventType === 'purchase') continue;
    const baseWeight = weights[event.eventType];
    if (typeof baseWeight !== 'number' || baseWeight === 0) continue;

    const decay = computeRecencyDecay(event.createdAt, now, halfLifeDays);
    if (event.eventType === 'search') {
      const cleaned = sanitizeSearchQuery(event.searchQuery);
      if (!cleaned) continue;
      hasSearchSignal = true;
      const effective = baseWeight * decay;
      totalSignalStrength += effective;
      for (const token of tokenize(cleaned)) {
        const idfWeight = tfidfIndex?.idf?.get(token) || 1;
        termAccumulator.set(token, (termAccumulator.get(token) || 0) + idfWeight * effective * 0.8);
      }
      if (event.category && event.category.toLowerCase() !== 'all') {
        const cat = event.category.trim().toLowerCase();
        categoryScores.set(cat, (categoryScores.get(cat) || 0) + effective * 0.5);
        const ts = event.createdAt ? new Date(event.createdAt).getTime() : 0;
        if (ts > (categoryRecency.get(cat) || 0)) categoryRecency.set(cat, ts);
      }
    } else if (event.product) {
      if (event.eventType === 'remove_from_cart') cartRemovedIds.add(String(event.product));
      addProductSignal(event.product, baseWeight, decay, event.createdAt, event.eventType);
    }
  }

  for (const order of orders) {
    if (!isEligibleOrder(order)) continue;
    const decay = computeRecencyDecay(order.createdAt, now, halfLifeDays);
    for (const item of Array.isArray(order.orderItems) ? order.orderItems : []) {
      if (!item?.product) continue;
      addProductSignal(item.product, weights.purchase, decay, order.createdAt, 'purchase');
    }
  }

  const positiveCategoryScores = new Map();
  let maxCategoryScore = 0;
  for (const [cat, score] of categoryScores.entries()) {
    const clamped = Math.max(0, score);
    if (clamped > 0) {
      positiveCategoryScores.set(cat, clamped);
      if (clamped > maxCategoryScore) maxCategoryScore = clamped;
    }
  }

  const normalizedCategoryAffinity = new Map();
  if (maxCategoryScore > 0) {
    for (const [cat, score] of positiveCategoryScores.entries()) {
      normalizedCategoryAffinity.set(cat, score / maxCategoryScore);
    }
  }

  const positiveTerms = new Map();
  for (const [term, val] of termAccumulator.entries()) {
    if (val > 0) positiveTerms.set(term, val);
  }

  const seedProductIds = Array.from(productAffinity.entries())
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([id]) => id);

  const normalizedCategoryRecency = new Map();
  for (const [cat, ts] of categoryRecency.entries()) {
    normalizedCategoryRecency.set(cat, computeRecencyDecay(ts, now, halfLifeDays));
  }

  let topCategory = null;
  let topCategoryScore = 0;
  for (const [cat, score] of normalizedCategoryAffinity.entries()) {
    if (score > topCategoryScore) {
      topCategoryScore = score;
      topCategory = cat;
    }
  }

  return {
    hasSignal: totalSignalStrength > 0.01,
    signalStrength: totalSignalStrength,
    categoryAffinity: normalizedCategoryAffinity,
    categoryRecency: normalizedCategoryRecency,
    productAffinity,
    productRecency,
    termVector: normalizeVector(positiveTerms),
    preferredLogPrice: priceWeightTotal > 0 ? weightedLogPriceSum / priceWeightTotal : null,
    interactedIds,
    purchasedIds,
    cartRemovedIds,
    seedProductIds,
    topCategory,
    signalsPresent: {
      view: hasViewSignal,
      search: hasSearchSignal,
      addToCart: hasCartSignal,
      purchase: hasPurchaseSignal,
    },
  };
}

export default {
  buildEligibleOrderFilter,
  isEligibleOrder,
  computeRecencyDecay,
  sanitizeSearchQuery,
  buildDedupeKey,
  buildUserBehaviourProfile,
};
