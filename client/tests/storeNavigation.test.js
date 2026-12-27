import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStoreSearch } from '../src/utils/storeNavigation.js';

test('store search trims and safely encodes text and category while preserving tracking', () => {
  const result = buildStoreSearch('  A&B headphones  ', 'Audio & Music');
  assert.equal(result.url, '/products?search=A%26B+headphones&category=Audio+%26+Music');
  assert.deepEqual(result.event, { eventType: 'search', searchQuery: 'A&B headphones', category: 'Audio & Music' });
});
test('category-only or empty searches navigate without generating search interactions', () => {
  assert.deepEqual(buildStoreSearch('   ', 'Audio'), { url: '/products?category=Audio', event: null });
  assert.deepEqual(buildStoreSearch('', 'all'), { url: '/products', event: null });
});
test('short queries still search but do not generate interactions; all is not sent as category', () => {
  assert.deepEqual(buildStoreSearch('a'), { url: '/products?search=a', event: null });
  assert.deepEqual(buildStoreSearch('USB'), { url: '/products?search=USB', event: { eventType: 'search', searchQuery: 'USB', category: '' } });
});
