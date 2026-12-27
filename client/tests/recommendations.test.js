import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  shouldSendGuestHeader,
  buildCartExclusionIds,
  getFbtMeta,
  getTrendingMeta,
  getPersonalizedMeta,
  sanitizeClientEvent,
} from '../src/utils/recommendationHelpers.js';

test('never sends guest header when authenticated or opted out', () => {
  assert.equal(
    shouldSendGuestHeader({ isAuthenticated: true, personalizationEnabled: true, guestToken: 'v1.a.b' }),
    false
  );
  assert.equal(
    shouldSendGuestHeader({ isAuthenticated: false, personalizationEnabled: false, guestToken: 'v1.a.b' }),
    false
  );
  assert.equal(
    shouldSendGuestHeader({ isAuthenticated: false, personalizationEnabled: true, guestToken: '' }),
    false
  );
  assert.equal(
    shouldSendGuestHeader({ isAuthenticated: false, personalizationEnabled: true, guestToken: 'v1.a.b' }),
    true
  );
});

test('deduplicates cart exclusion IDs cleanly', () => {
  const ids = buildCartExclusionIds([
    { product: { _id: 'p1' } },
    { product: { _id: 'p2' } },
    { product: { _id: 'p1' } },
    { productId: 'p3' },
  ]);
  assert.deepEqual(ids, ['p1', 'p2', 'p3']);
});

test('uses truthful headings for FBT, trending, and personalized fallbacks', () => {
  assert.equal(getFbtMeta('co_purchase').title, 'Frequently Bought Together');
  assert.equal(getFbtMeta('co_interaction').title, 'Often Explored Together');
  assert.equal(getFbtMeta('related_fallback').title, 'Related Products You May Consider');
  assert.equal(getTrendingMeta('trending_engagement').title, 'Trending Products');
  assert.equal(getTrendingMeta('popular_fallback').title, 'Top-Rated Products');
  assert.equal(
    getPersonalizedMeta({ personalized: false, personalizationEnabled: false, isAuthenticated: true }).title,
    'Popular Picks'
  );
});

test('rejects client-submitted purchase events and short searches', () => {
  assert.equal(sanitizeClientEvent({ eventType: 'purchase', productId: 'p1' }), null);
  assert.equal(sanitizeClientEvent({ eventType: 'search', searchQuery: 'a' }), null);
  assert.deepEqual(
    sanitizeClientEvent({ eventType: 'search', searchQuery: '  headphones  ', category: 'Audio' }),
    { eventType: 'search', searchQuery: 'headphones', category: 'Audio' }
  );
  assert.deepEqual(
    sanitizeClientEvent({ eventType: 'view', productId: 'p1' }),
    { eventType: 'view', productId: 'p1' }
  );
});
