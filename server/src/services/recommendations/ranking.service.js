import { RECOMMENDATION_CONFIG } from '../../config/recommendations.js';
import {
  computeProductSimilarity,
  computeUserContentSimilarity,
  priceProximity,
} from './similarity.service.js';

function compareScoredItems(a, b) {
  const scoreDiff = b.score - a.score;
  if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;

  const ratingDiff = (b.product.rating || 0) - (a.product.rating || 0);
  if (Math.abs(ratingDiff) > 1e-9) return ratingDiff;

  const reviewDiff = (b.product.numReviews || 0) - (a.product.numReviews || 0);
  if (reviewDiff !== 0) return reviewDiff;

  return String(a.product._id || '').localeCompare(String(b.product._id || ''));
}

export function applyCategoryDiversity(scoredItems, limit, maxPerCategory = 2) {
  if (!Array.isArray(scoredItems) || scoredItems.length === 0 || limit <= 0) return [];
  const chosen = [];
  const deferred = [];
  const counts = new Map();

  for (const item of scoredItems) {
    if (chosen.length >= limit) break;
    const cat = String(item.product.category || '').trim().toLowerCase() || 'uncategorized';
    const current = counts.get(cat) || 0;
    if (current < maxPerCategory) {
      chosen.push(item);
      counts.set(cat, current + 1);
    } else {
      deferred.push(item);
    }
  }

  for (const item of deferred) {
    if (chosen.length >= limit) break;
    chosen.push(item);
  }
  return chosen;
}

export function computePopularityMap(products, trendingRawScores = new Map()) {
  const scores = new Map();
  if (!Array.isArray(products) || products.length === 0) return scores;

  const priorMean = 4.2;
  const priorWeight = 15;
  let maxReviews = 0;
  let maxTrending = 0;

  for (const p of products) {
    const id = String(p._id || '');
    const reviews = Math.max(0, Number(p.numReviews) || 0);
    if (reviews > maxReviews) maxReviews = reviews;
    const trend = Math.max(0, Number(trendingRawScores.get(id)) || 0);
    if (trend > maxTrending) maxTrending = trend;
  }

  for (const p of products) {
    const id = String(p._id || '');
    const rating = Math.max(0, Math.min(5, Number(p.rating) || priorMean));
    const reviews = Math.max(0, Number(p.numReviews) || 0);
    const bayesianRating = (reviews * rating + priorWeight * priorMean) / (reviews + priorWeight);
    const ratingNorm = bayesianRating / 5;
    const reviewNorm = maxReviews > 0 ? Math.log1p(reviews) / Math.log1p(maxReviews) : 0;
    const basePopularity = 0.65 * ratingNorm + 0.35 * reviewNorm;

    if (maxTrending > 0) {
      const trendingNorm =
        Math.log1p(Math.max(0, Number(trendingRawScores.get(id)) || 0)) / Math.log1p(maxTrending);
      scores.set(id, Math.max(0, Math.min(1, 0.4 * basePopularity + 0.6 * trendingNorm)));
    } else {
      scores.set(id, Math.max(0, Math.min(1, basePopularity)));
    }
  }

  return scores;
}

function resolveExplanation({
  contributions,
  profile,
  category,
  collabBasis,
  hasTrendingData,
  context,
}) {
  if (context === 'cart' && contributions.collaborative > 0.05 && collabBasis === 'co_purchase') {
    return { code: 'frequently_bought_together', label: 'Frequently purchased together' };
  }
  if (!profile?.hasSignal) {
    return hasTrendingData
      ? { code: 'trending', label: 'Trending now' }
      : { code: 'popular_fallback', label: 'Top-rated pick' };
  }

  const ranked = [
    ['collaborative', contributions.collaborative],
    ['behaviour', contributions.behaviour],
    ['content', contributions.content],
    ['recency', contributions.recency],
    ['popularity', contributions.popularity],
  ].sort((a, b) => b[1] - a[1]);

  const [dominant, value] = ranked[0];
  if (dominant === 'collaborative' && value > 0) {
    return collabBasis === 'co_purchase'
      ? { code: 'frequently_bought_together', label: 'Frequently purchased together' }
      : { code: 'co_interaction', label: 'Popular with shoppers like you' };
  }
  if (dominant === 'behaviour' && value > 0) {
    return profile.signalsPresent?.purchase
      ? { code: 'category_affinity', label: 'Popular in your favourite category' }
      : { code: 'recent_views', label: 'Based on your recent views' };
  }
  if (dominant === 'content' && value > 0) {
    return { code: 'similar_explored', label: 'Similar to products you explored' };
  }
  if (dominant === 'recency' && value > 0) {
    return { code: 'recent_views', label: 'Based on your recent views' };
  }
  if (profile.topCategory && category.toLowerCase() === profile.topCategory) {
    return { code: 'category_affinity', label: 'Popular in your favourite category' };
  }
  return hasTrendingData
    ? { code: 'trending', label: 'Trending now' }
    : { code: 'popular_fallback', label: 'Top-rated pick' };
}

export function filterEligibleCandidates(products, excludeIds = new Set()) {
  const seen = new Set();
  const eligible = [];
  for (const product of Array.isArray(products) ? products : []) {
    if (!product || !product._id) continue;
    const id = String(product._id);
    if (seen.has(id) || excludeIds.has(id)) continue;
    if (product.isActive !== true) continue;
    if (!Number.isFinite(product.stock) || product.stock <= 0) continue;
    seen.add(id);
    eligible.push(product);
  }
  return eligible;
}

export function rankHybridRecommendations({
  products = [],
  profile = null,
  tfidfIndex = null,
  collabScores = new Map(),
  collabBasisByProduct = new Map(),
  trendingRawScores = new Map(),
  excludeIds = new Set(),
  context = 'home',
  limit = RECOMMENDATION_CONFIG.bounds.defaultLimit,
  config = RECOMMENDATION_CONFIG,
}) {
  const eligible = filterEligibleCandidates(products, excludeIds);
  if (eligible.length === 0) return [];

  const popularityMap = computePopularityMap(eligible, trendingRawScores);
  const hasTrendingData = trendingRawScores.size > 0;
  const hasBehaviour = Boolean(profile?.hasSignal);
  const hasCollab = collabScores.size > 0;
  const baseWeights = config.hybridWeights;

  const activeWeights = {
    content: hasBehaviour && profile.termVector?.size > 0 ? baseWeights.content : 0,
    behaviour: hasBehaviour ? baseWeights.behaviour : 0,
    collaborative: hasCollab ? baseWeights.collaborative : 0,
    popularity: baseWeights.popularity,
    recency: hasBehaviour ? baseWeights.recency : 0,
  };
  const weightSum = Object.values(activeWeights).reduce((acc, w) => acc + w, 0) || 1;
  const normalizedWeights = {
    content: activeWeights.content / weightSum,
    behaviour: activeWeights.behaviour / weightSum,
    collaborative: activeWeights.collaborative / weightSum,
    popularity: activeWeights.popularity / weightSum,
    recency: activeWeights.recency / weightSum,
  };

  const scored = eligible.map((product) => {
    const id = String(product._id);
    const cat = String(product.category || '').trim().toLowerCase();

    const contentSignal = hasBehaviour
      ? computeUserContentSimilarity(profile.termVector, product, tfidfIndex)
      : 0;

    let behaviourSignal = 0;
    if (hasBehaviour) {
      const catAffinity = profile.categoryAffinity.get(cat) || 0;
      let priceCompat = 0.5;
      if (profile.preferredLogPrice !== null && Number.isFinite(product.pricePaise) && product.pricePaise > 0) {
        priceCompat = priceProximity(
          Math.exp(profile.preferredLogPrice),
          product.pricePaise,
          config.priceBandwidth
        );
      }
      behaviourSignal = Math.max(0, Math.min(1, 0.75 * catAffinity + 0.25 * priceCompat));
    }

    const collabSignal = Math.max(0, Math.min(1, Number(collabScores.get(id)) || 0));
    const popularitySignal = popularityMap.get(id) || 0;
    const recencySignal = hasBehaviour ? (profile.categoryRecency.get(cat) || 0) : 0;

    let repetitionMultiplier = 1;
    if (hasBehaviour && profile.cartRemovedIds?.has(id)) {
      repetitionMultiplier = 0.65;
    } else if (hasBehaviour && profile.purchasedIds?.has(id) && context === 'home') {
      repetitionMultiplier = 0.55;
    } else if (hasBehaviour && profile.interactedIds?.has(id) && context === 'home') {
      repetitionMultiplier = 0.85;
    }

    const contributions = {
      content: normalizedWeights.content * contentSignal,
      behaviour: normalizedWeights.behaviour * behaviourSignal,
      collaborative: normalizedWeights.collaborative * collabSignal,
      popularity: normalizedWeights.popularity * popularitySignal,
      recency: normalizedWeights.recency * recencySignal,
    };

    const rawScore =
      contributions.content +
      contributions.behaviour +
      contributions.collaborative +
      contributions.popularity +
      contributions.recency;

    const explanation = resolveExplanation({
      contributions,
      profile,
      category: String(product.category || ''),
      collabBasis: collabBasisByProduct.get(id) || null,
      hasTrendingData,
      context,
    });

    return {
      product,
      score: Number((rawScore * repetitionMultiplier).toFixed(6)),
      reasonCode: explanation.code,
      reason: explanation.label,
      signals: {
        content: Number(contentSignal.toFixed(4)),
        behaviour: Number(behaviourSignal.toFixed(4)),
        collaborative: Number(collabSignal.toFixed(4)),
        popularity: Number(popularitySignal.toFixed(4)),
        recency: Number(recencySignal.toFixed(4)),
      },
    };
  });

  scored.sort(compareScoredItems);
  return applyCategoryDiversity(scored, limit, config.bounds.maxCategoryShare);
}

export function rankSimilarProducts({
  targetProduct,
  products = [],
  tfidfIndex = null,
  limit = 6,
  config = RECOMMENDATION_CONFIG,
}) {
  if (!targetProduct || !targetProduct._id) return [];
  const eligible = filterEligibleCandidates(products, new Set([String(targetProduct._id)]));

  const scored = eligible.map((product) => {
    const sim = computeProductSimilarity(targetProduct, product, tfidfIndex, config);
    const reason = sim.sameCategory
      ? { code: 'similar_category', label: `Similar ${targetProduct.category} item` }
      : { code: 'similar_content', label: 'Similar attributes & description' };
    return {
      product,
      score: Number(sim.score.toFixed(6)),
      reasonCode: reason.code,
      reason: reason.label,
      signals: {
        textSimilarity: Number(sim.textSimilarity.toFixed(4)),
        sameCategory: sim.sameCategory,
        priceSimilarity: Number(sim.priceSimilarity.toFixed(4)),
      },
    };
  });

  scored.sort(compareScoredItems);
  return scored.slice(0, limit);
}

export default {
  applyCategoryDiversity,
  computePopularityMap,
  filterEligibleCandidates,
  rankHybridRecommendations,
  rankSimilarProducts,
};
