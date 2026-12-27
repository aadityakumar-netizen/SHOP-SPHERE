/**
 * Centralized, configurable defaults for the ShopSphere Personalized
 * Product Recommendation Engine.
 *
 * Weights, decay constants, thresholds, and bounds live here so ranking
 * behavior can be tuned or tested without changing algorithm code.
 */
export const RECOMMENDATION_CONFIG = Object.freeze({
  // Interaction weights representing relative purchase intent.
  // Note: 'purchase' is derived exclusively from verified backend Order records
  // and is rejected on client-submitted interaction endpoints.
  // 'wishlist' is reserved for future extensibility (ShopSphere currently has no wishlist feature).
  weights: Object.freeze({
    view: 1,
    search: 2,
    wishlist: 3, // reserved slot; not currently emitted
    add_to_cart: 5,
    remove_from_cart: -2,
    purchase: 10,
  }),

  // Exponential recency decay: weight(age) = base * exp(-ln(2) * ageDays / halfLifeDays)
  recency: Object.freeze({
    halfLifeDays: 14,
    trendingHalfLifeDays: 7,
  }),

  // Hybrid ranking weights (sum = 1.0 when all signals are active).
  // When behavioural or collaborative signals are unavailable (cold-start),
  // active weights are renormalized proportionally.
  hybridWeights: Object.freeze({
    content: 0.30,
    behaviour: 0.25,
    collaborative: 0.20,
    popularity: 0.15,
    recency: 0.10,
  }),

  // Similarity sub-weights for product-to-product comparison
  similarityWeights: Object.freeze({
    text: 0.55,
    category: 0.30,
    price: 0.15,
  }),

  // Log-price Gaussian bandwidth (standard deviation in log space).
  // At 0.85, a product priced ~2.3x higher/lower scores ~0.61 proximity.
  priceBandwidth: 0.85,

  // Duplicate event suppression windows (milliseconds)
  dedupeWindowMs: Object.freeze({
    view: 30 * 60 * 1000, // 30 minutes
    search: 10 * 60 * 1000, // 10 minutes
    add_to_cart: 5 * 60 * 1000, // 5 minutes
    remove_from_cart: 5 * 60 * 1000, // 5 minutes
  }),

  // Collaborative filtering minimum thresholds to avoid noisy correlations
  collaborative: Object.freeze({
    minOrderSupport: 2, // minimum distinct orders containing the anchor product
    minOrderCoOccurrence: 2, // minimum distinct users buying both products
    minInteractionActors: 2, // minimum distinct actors with positive interactions on anchor
    minInteractionCoOccurrence: 2, // minimum distinct actors interacting with both
    maxOrdersScanned: 500,
    maxInteractionsScanned: 2000,
    lookbackDays: 180,
  }),

  // Trending calculation defaults
  trending: Object.freeze({
    defaultDays: 30,
    maxDays: 90,
    minSignalsForTrending: 3, // below this, transparently fall back to rating/popularity
    maxOrdersScanned: 500,
    maxInteractionsScanned: 2500,
  }),

  // Query and retention bounds (serverless / Atlas free-tier friendly)
  bounds: Object.freeze({
    maxCandidates: 250,
    maxUserInteractions: 200,
    maxUserOrders: 50,
    defaultLimit: 8,
    maxLimit: 24,
    maxSearchLength: 100,
    maxCategoryLength: 80,
    retentionDays: 90,
    maxCategoryShare: 2, // soft cap per category before relaxing for small catalogs
  }),

  // Opportunistic per-instance in-memory micro-cache.
  // NOT shared or persistent across Vercel serverless instances.
  // Personalized entries are always validated against authoritative User state
  // and immediately invalidated on clear-history or opt-out within the instance.
  cache: Object.freeze({
    ttlMs: 30 * 1000, // 30 seconds for public/aggregate results
    personalizedTtlMs: 15 * 1000, // 15 seconds max per-instance micro-cache
    maxEntries: 250,
  }),

  // Signed guest session token lifetime (30 days)
  guestSession: Object.freeze({
    cookieName: 'shopsphere_rec_guest',
    headerName: 'x-guest-session',
    ttlSeconds: 30 * 24 * 60 * 60,
  }),
});

/**
 * Resolve retention TTL in seconds for MongoDB TTL index on UserInteraction.
 */
export function getRetentionSeconds(config = RECOMMENDATION_CONFIG) {
  return config.bounds.retentionDays * 24 * 60 * 60;
}

export default RECOMMENDATION_CONFIG;
