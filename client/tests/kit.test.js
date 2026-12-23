import assert from 'node:assert/strict';
import test from 'node:test';
import { readBudget, buildKit, availableProducts, mergeKit } from '../src/utils/kit.js';

const item = (_id, category, pricePaise, rating, stock = 1) =>
  ({ _id, name: _id, category, pricePaise, rating, stock, isActive: true });
const a = item('a', 'Audio', 10000, 4.8);
const b = item('b', 'Audio', 7000, 4.7);
const c = item('c', 'Desk', 8000, 4.6);
const d = item('d', 'Desk', 5000, 3.2);
const options = [a, b, c, d];
const categories = ['Audio', 'Desk'];

test('budget parsing preserves exact paise and rejects invalid amounts', () => {
  assert.equal(readBudget('12.01'), 1201);
  assert.equal(readBudget('105.9'), 10590);
  for (const invalid of ['', null, '0', '-1', '1e3', '0.006', 'abc']) {
    assert.equal(readBudget(invalid), null);
  }
});

test('optimizes across categories rather than choosing the highest single rating first', () => {
  const kit = buildKit(options, categories, 15000);
  assert.deepEqual(kit.items, [b, c]);
  assert.equal(kit.total, 15000);
  assert.equal(kit.score, 93);
  assert.deepEqual(buildKit(options, categories, 15000, new Map([['Audio', 'a']])).items, [a, d]);
});

test('minimum cost respects locks and never drops categories or buys an extra unit', () => {
  assert.equal(buildKit(options, categories, 11999).minimum, 12000);
  const locks = new Map([['Audio', 'a']]);
  assert.equal(buildKit(options, categories, 14500, locks).minimum, 15000);
  assert.deepEqual(buildKit([b, c], categories, 30000, locks).missing, ['Audio']);
  assert.deepEqual(buildKit(options, [], 15000), { state: 'empty' });
  assert.equal(buildKit(options, categories, null).state, 'budget');
});

test('ties use lower cost, then a deterministic ID regardless of catalog order', () => {
  const e = { ...a, pricePaise: 9000, _id: 'e' };
  const f = { ...e, _id: 'f' };
  for (const products of [[a, e, f], [f, e, a]]) {
    assert.deepEqual(buildKit(products, ['Audio'], 10000).items, [e]);
  }
});

test('skips unavailable products including the last unit already in the cart', () => {
  const cart = [{ product: a, quantity: 1 }];
  const catalog = [a, b, { ...c, stock: 0 }, { ...d, isActive: false }];
  assert.deepEqual(availableProducts(catalog, cart), [b]);
});

test('a stock loss or price change rejects the whole addition without touching earlier lines', () => {
  const cart = [{ product: a, quantity: 1 }];
  const restocked = { ...a, stock: 2 };
  assert.equal(mergeKit(cart, [c, a], [c, a]), null);
  assert.equal(mergeKit(cart, [c, a], [restocked, { ...c, pricePaise: 9900 }]), null);
  assert.equal(mergeKit(cart, [c, a], [restocked]), null);
  assert.equal(mergeKit(cart, [c, c], [c]), null);
  const result = mergeKit(cart, [c, a], [restocked, c]);
  assert.deepEqual(result.map(r => r.quantity), [2, 1]);
  assert.deepEqual(cart, [{ product: a, quantity: 1 }]);
});

test('matches exhaustive search for 300 deterministic catalogs and budgets', () => {
  let seed = 731;
  function roll(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  }
  for (let i = 0; i < 300; i++) {
    const names = Array.from({ length: 2 + roll(4) }, (_, n) => 'category' + n);
    const groups = names.map(name => Array.from({ length: 1 + roll(4) }, (_, j) =>
      item(name + j, name, 100 + roll(60000), roll(51) / 10)));
    const budget = 100 + roll(200000);
    const possible = groups.reduce((sets, group) =>
      sets.flatMap(set => group.map(p => ({
        total: set.total + p.pricePaise,
        score: set.score + Math.round(p.rating * 10),
      }))), [{ total: 0, score: 0 }]);
    const best = possible.filter(x => x.total <= budget)
      .sort((x, y) => y.score - x.score || x.total - y.total)[0];
    const actual = buildKit(groups.flat(), names, budget);
    if (best) {
      assert.equal(actual.score, best.score);
      assert.equal(actual.total, best.total);
      assert.equal(actual.items.length, names.length);
    } else {
      assert.equal(actual.state, 'short');
      assert.equal(actual.minimum, Math.min(...possible.map(x => x.total)));
    }
  }
});
