import test from 'node:test';
import assert from 'node:assert/strict';
import { accountReturnPath } from '../src/utils/accountPresentation.js';
import { routeTitle } from '../src/utils/routePresentation.js';
import { saleTimes } from '../src/utils/flashSale.js';

test('wishlist sign-in returns to the original storefront route, never an external URL', () => {
  for (const pathname of ['/','/wishlist','/products','/products/mechanical-keyboard','/flash-sales']) assert.equal(accountReturnPath({pathname,search:'?sort=price'}),pathname+'?sort=price');
  for (const pathname of ['//untrusted.invalid','https://untrusted.invalid','/products/../admin']) assert.equal(accountReturnPath({pathname}),'/profile');
  assert.equal(routeTitle('/wishlist'),'My wishlist | ShopSphere');
});

test('saved catalogue products use server-relative sale expiry and tolerate unavailable products', () => {
  const data={serverTime:'2026-01-01T00:00:00.000Z',items:[{productId:'a',product:null},{productId:'b',product:{flashSale:{endsAt:'2026-01-01T00:01:00.000Z'}}}]};
  assert.equal(saleTimes(data,1000).items[1].product.flashSale.deadline,61000);
  assert.equal(data.items[0].product,null);
});
