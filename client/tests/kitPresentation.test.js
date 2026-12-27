import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialKitCategories, budgetAllocation, kitRating } from '../src/utils/kitPresentation.js';

test('starting categories consider all purchasable products and cart stock', () => {
  const p = (category, stock, id) => ({_id:id, category, stock, pricePaise:100});
  const items = [p('Audio',1,'a'),p('Electronics',1,'e'),p('Wearables',0,'w'),p('Photography',4,'p')];
  assert.deepEqual(initialKitCategories(items, [{product:{_id:'a'},quantity:1}]), ['Electronics']);
  assert.deepEqual(initialKitCategories([items[3]], []), ['Photography']);
  assert.deepEqual(initialKitCategories([items[2]], []), []);
});
test('budget allocation uses exact paise and handles infeasible kits', () => {
  const kit = {state:'ready',total:999,items:[{category:'Audio',pricePaise:333},{category:'Electronics',pricePaise:666}]};
  const result = budgetAllocation(kit, 1000);
  assert.equal(result.remaining,1);
  assert.equal(result.percent,100);
  assert.deepEqual(result.entries.map(e=>e.price),[333,666]);
  assert.equal(budgetAllocation(kit, 998), null);
  assert.equal(budgetAllocation({state:'short'},1000),null);
});
test('rating label never invents review information', () => {
  assert.equal(kitRating({rating:4.25,numReviews:3}),'4.3');
  assert.equal(kitRating({rating:5,numReviews:0}),null);
  assert.equal(kitRating({rating:'4.2',numReviews:2}),null);
});
