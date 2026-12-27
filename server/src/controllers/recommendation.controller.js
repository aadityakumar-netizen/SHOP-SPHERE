import { quoteProduct } from '../services/flashSale.service.js';
﻿import {
  createGuestSessionToken,
  setGuestSessionCookie,
  clearGuestSessionCookie,
} from '../utils/guestSession.js';
import {
  hydrateLiveItems,
  getPersonalizedRecommendations,
  getSimilarProducts,
  getFrequentlyBoughtTogether,
  getTrendingProducts,
  getRecentlyViewed,
  recordInteraction,
  clearHistory,
  getPreferences,
  updatePreferences,
} from '../services/recommendations/recommendation.service.js';

async function liveQuote(data, includeUnavailable = false) {
  const items = await hydrateLiveItems(data.items, includeUnavailable);
  const now = new Date();
  return { ...data, serverTime: now, items:items.map(entry => ({...entry,product:quoteProduct(entry.product,now)})) };
}

function parseExcludeIds(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 30);
}

/**
 * POST /api/v1/recommendations/guest-session
 * Issue a server-signed opaque guest session token (never a raw client UUID).
 */
export async function issueGuestSession(req, res) {
  if (req.user) {
    return res.status(400).json({
      success: false,
      message: 'Authenticated sessions do not use guest recommendation tokens.',
    });
  }
  const { token, expiresAt } = createGuestSessionToken();
  setGuestSessionCookie(res, token, expiresAt);
  return res.status(201).json({
    success: true,
    guestSessionToken: token,
    expiresAt: expiresAt.toISOString(),
  });
}

/**
 * GET /api/v1/recommendations/personalized
 */
export async function getPersonalized(req, res) {
  try {
    const context = req.query.context === 'cart' ? 'cart' : 'home';
    const data = await getPersonalizedRecommendations({
      user: req.user,
      guestId: req.guestId,
      limit: req.query.limit,
      excludeIds: parseExcludeIds(req.query.exclude),
      context,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({ success: true, ...await liveQuote(data) });
  } catch (error) {
    console.error('[RECOMMENDATIONS] getPersonalized failed safely:', error.message);
    return res.status(200).json({
      success: true,
      items: [],
      personalized: false,
      basis: 'degraded_fallback',
      signalCount: 0,
    });
  }
}

/**
 * GET /api/v1/recommendations/similar/:id
 */
export async function getSimilar(req, res) {
  try {
    const data = await getSimilarProducts(req.params.id, { limit: req.query.limit });
    if (data.notFound) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    return res.status(200).json({
      success: true,
      anchorProductId: data.anchorProductId,
      basis: data.basis,
      ...await liveQuote({items:data.items}),
    });
  } catch (error) {
    console.error('[RECOMMENDATIONS] getSimilar failed safely:', error.message);
    return res.status(200).json({ success: true, items: [], basis: 'degraded_fallback' });
  }
}

/**
 * GET /api/v1/recommendations/frequently-bought-together/:id
 */
export async function getFBT(req, res) {
  try {
    const data = await getFrequentlyBoughtTogether(req.params.id, { limit: req.query.limit });
    if (data.notFound) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    return res.status(200).json({
      success: true,
      anchorProductId: data.anchorProductId,
      basis: data.basis,
      supportCount: data.supportCount,
      ...await liveQuote({items:data.items}),
    });
  } catch (error) {
    console.error('[RECOMMENDATIONS] getFBT failed safely:', error.message);
    return res.status(200).json({ success: true, items: [], basis: 'degraded_fallback' });
  }
}

/**
 * GET /api/v1/recommendations/trending
 */
export async function getTrending(req, res) {
  try {
    const data = await getTrendingProducts({
      limit: req.query.limit,
      days: req.query.days,
    });
    return res.status(200).json({ success: true, ...await liveQuote(data) });
  } catch (error) {
    console.error('[RECOMMENDATIONS] getTrending failed safely:', error.message);
    return res.status(200).json({ success: true, items: [], basis: 'degraded_fallback' });
  }
}

/**
 * GET /api/v1/recommendations/recently-viewed
 */
export async function getRecent(req, res) {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const data = await getRecentlyViewed({
      user: req.user,
      guestId: req.guestId,
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, ...await liveQuote(data, true) });
  } catch (error) {
    console.error('[RECOMMENDATIONS] getRecent failed safely:', error.message);
    return res.status(200).json({ success: true, items: [] });
  }
}

/**
 * POST /api/v1/recommendations/interactions
 */
export async function trackInteraction(req, res) {
  try {
    const activeGuestId = req.guestId;

    if (!req.user && !activeGuestId) {
      return res.status(401).json({
        success: false,
        message: 'A valid account or signed guest session is required to record interactions.',
      });
    }

    const result = await recordInteraction({
      user: req.user,
      guestId: activeGuestId,
      eventType: req.body.eventType,
      productId: req.body.productId,
      category: req.body.category,
      searchQuery: req.body.searchQuery,
    });

    if (result.statusCode === 404) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    if (result.statusCode === 400) {
      return res.status(400).json({ success: false, message: 'Invalid interaction payload.' });
    }

    return res.status(result.recorded ? 201 : 200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[RECOMMENDATIONS] trackInteraction failed safely:', error.message);
    return res.status(200).json({
      success: true,
      recorded: false,
      reason: 'degraded_fallback',
    });
  }
}

/**
 * DELETE /api/v1/recommendations/history
 */
export async function deleteHistory(req, res) {
  try {
    if (!req.user && !req.guestId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication or a valid signed guest session is required to clear history.',
      });
    }

    const result = await clearHistory({ user: req.user, guestId: req.guestId });
    if (!req.user) {
      clearGuestSessionCookie(res);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).json({
      success: true,
      message: 'Recommendation history cleared.',
      ...result,
    });
  } catch (error) {
    console.error('[RECOMMENDATIONS] deleteHistory failed:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Could not clear recommendation history. Please try again.',
    });
  }
}

/**
 * GET /api/v1/recommendations/preferences
 */
export async function getUserPreferences(req, res, next) {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const prefs = await getPreferences(req.user);
    return res.status(200).json({ success: true, preferences: prefs });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/v1/recommendations/preferences
 */
export async function patchUserPreferences(req, res, next) {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const prefs = await updatePreferences(req.user, {
      personalizationEnabled: req.body.personalizationEnabled,
    });
    return res.status(200).json({
      success: true,
      message: prefs.personalizationEnabled
        ? 'Personalized recommendations enabled.'
        : 'Personalized recommendations disabled.',
      preferences: prefs,
    });
  } catch (error) {
    return next(error);
  }
}

export default {
  issueGuestSession,
  getPersonalized,
  getSimilar,
  getFBT,
  getTrending,
  getRecent,
  trackInteraction,
  deleteHistory,
  getUserPreferences,
  patchUserPreferences,
};
