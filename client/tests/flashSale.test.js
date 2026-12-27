import test from 'node:test';
import assert from 'node:assert/strict';
import { saleTimes, countdown, cartQuote } from '../src/utils/flashSale.js';
import { mergeKit } from '../src/utils/kit.js';

const product = {
  _id: 'headphones', name: 'Headphones', category: 'Audio', imageUrl: '/audio.jpg', slug: 'audio',
  pricePaise: 799900, stock: 7,
};
const deal = {
  ...product, pricePaise: 599990, stock: 2,
  flashSale: { remaining: 2, regularPricePaise: 799900, endsAt: '2026-12-23T12:30:00Z' },
};

test('catalog and detail countdowns use the server clock and stop at zero', () => {
  const serverTime = '2026-12-23T12:00:00Z';
  const now = 100;
  const listing = saleTimes({ products: [product, structuredClone(deal)], serverTime }, now);
  const detail = saleTimes({ product: structuredClone(deal), serverTime }, now);
  assert.equal(listing.products[1].flashSale.deadline, detail.product.flashSale.deadline);
  assert.equal(countdown(detail.product.flashSale.deadline - now), '00:30:00');
  assert.equal(countdown(86400000), '24:00:00');
  assert.equal(countdown(5), '00:00:01');
  assert.equal(countdown(-1), '00:00:00');
});

test('a refreshed cart flags missing stock without dropping items or changing quantities', () => {
  const cart = [{ product, quantity: 3 }];
  const discounted = cartQuote(cart, [deal]);
  assert.equal(discounted[0].product.pricePaise, 599990);
  assert.equal(discounted[0].product.stock, 2);
  assert.equal(discounted[0].quantity, 3);
  const regular = cartQuote(discounted, [product]);
  assert.equal(regular[0].product.pricePaise, 799900);
  assert.equal(regular[0].product.flashSale, undefined);
  assert.equal(cartQuote(regular, [])[0].product.stock, 0);
  assert.equal(cart[0].product.stock, 7);
});

test('the kit preserves the offer and rejects a stale deal at add-to-cart', () => {
  const kit = mergeKit([], [deal], [deal]);
  assert.equal(kit[0].product.flashSale.remaining, 2);
  assert.equal(mergeKit([], [deal], [product]), null);
  assert.equal(mergeKit([{ product: deal, quantity: 2 }], [deal], [deal]), null);
});

test('cart and recommendation responses project the same expiration clock', () => {
  const now = 500, serverTime = '2026-12-23T12:00:00Z';
  for (const entry of [{ product: structuredClone(deal) }, structuredClone(deal)]) {
    const data = saleTimes({ items: [entry], serverTime }, now);
    assert.equal((data.items[0].product || data.items[0]).flashSale.deadline,now+1800000);
  }
  assert.equal(countdown(NaN),'00:00:00');
});
