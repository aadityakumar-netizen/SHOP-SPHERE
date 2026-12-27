const ALLOWED_EVENTS = new Set(['view', 'search', 'add_to_cart', 'remove_from_cart']);

export function shouldSendGuestHeader({ isAuthenticated, personalizationEnabled, guestToken }) {
  if (isAuthenticated) return false;
  if (!personalizationEnabled) return false;
  return Boolean(guestToken && typeof guestToken === 'string' && guestToken.trim().length > 0);
}

export function buildCartExclusionIds(cartItems) {
  if (!Array.isArray(cartItems)) return [];
  const seen = new Set();
  const ids = [];
  for (const item of cartItems) {
    const id = item?.product?._id || item?.productId;
    if (!id) continue;
    const str = String(id);
    if (!seen.has(str)) {
      seen.add(str);
      ids.push(str);
    }
  }
  return ids;
}

export function getFbtMeta(basis) {
  if (basis === 'co_purchase') {
    return {
      title: 'Frequently Bought Together',
      subtitle: 'Based on verified orders placed by ShopSphere customers',
      badge: 'Verified co-purchases',
    };
  }
  if (basis === 'co_interaction') {
    return {
      title: 'Often Explored Together',
      subtitle: 'Based on products shoppers frequently viewed or added together',
      badge: 'Co-viewed patterns',
    };
  }
  return {
    title: 'Related Products You May Consider',
    subtitle: 'Complementary picks while more purchase history builds up',
    badge: 'Related suggestions',
  };
}

export function getTrendingMeta(basis) {
  if (basis === 'trending_engagement') {
    return {
      title: 'Trending Products',
      subtitle: 'Ranked by recent views, cart additions, and verified orders',
      badge: 'Live activity',
    };
  }
  return {
    title: 'Top-Rated Products',
    subtitle: 'Highest-rated in-stock picks while recent activity builds up',
    badge: 'Catalog popularity',
  };
}

export function getPersonalizedMeta({ personalized, personalizationEnabled, isAuthenticated }) {
  if (!personalizationEnabled) {
    return {
      title: 'Popular Picks',
      subtitle: 'Personalization is turned off — showing general top-rated products',
      badge: 'Tracking paused',
    };
  }
  if (personalized) {
    return {
      title: 'Recommended for You',
      subtitle: isAuthenticated
        ? 'Tailored from your recent views, searches, cart activity, and orders'
        : 'Tailored to this guest session — never linked to other accounts',
      badge: 'Personalized',
    };
  }
  return {
    title: 'Recommended for You',
    subtitle: 'Start exploring products to personalize these picks for you',
    badge: 'Starter picks',
  };
}

export function sanitizeClientEvent(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const eventType = String(payload.eventType || '').trim();
  if (!ALLOWED_EVENTS.has(eventType)) return null;

  if (eventType === 'search') {
    const query = String(payload.searchQuery || '').trim().slice(0, 100);
    if (query.length < 2) return null;
    const category = payload.category ? String(payload.category).trim().slice(0, 80) : '';
    return { eventType, searchQuery: query, ...(category && { category }) };
  }

  const productId = String(payload.productId || '').trim();
  if (!productId) return null;
  return { eventType, productId };
}
