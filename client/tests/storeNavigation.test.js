import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStoreSearch, parseShoppingQuery } from '../src/utils/storeNavigation.js';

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

test('shopping budget language converts into accurate URL filters in rupees',()=>{
  assert.equal(buildStoreSearch('headphones under ₹3,000').url,'/products?search=headphones&maxPrice=2999.99');
  assert.deepEqual(parseShoppingQuery('wireless keyboard up to 1500'),{terms:'wireless keyboard',max:150000});
  assert.deepEqual(parseShoppingQuery('laptop above Rs. 50000'),{terms:'laptop',min:5000001});
  assert.deepEqual(parseShoppingQuery('camera at least INR 999.99'),{terms:'camera',min:99999});
  assert.deepEqual(parseShoppingQuery('Galaxy S24 128GB'),{terms:'Galaxy S24 128GB'});
  assert.deepEqual(parseShoppingQuery('keyboard under -100'),{terms:'keyboard under -100'});
});
