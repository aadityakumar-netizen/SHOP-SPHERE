import test from 'node:test';
import assert from 'node:assert/strict';
import { kitPayload, kitQuote, kitTemplates, makeTemplate } from '../src/utils/customKit.js';
import { accountReturnPath } from '../src/utils/accountPresentation.js';
import { routePreviewApiRequest } from '../src/utils/previewApiRequest.js';

const products = [
  { _id:'a', name:'Keyboard', category:'Electronics', pricePaise:120000, stock:2 },
  { _id:'b', name:'Mouse', category:'Electronics', pricePaise:80000, stock:1 },
  { _id:'c', name:'Headphones', category:'Audio', pricePaise:100000, stock:0 },
  { _id:'d', name:'Backpack', category:'Accessories', pricePaise:110000, stock:1, isActive:false },
];
const items = products.slice(0,2).map(({_id,name}) => ({productId:_id,name}));
test('custom kit supports multiple products in the same category and current prices', () => {
  const quote = kitQuote(items, products);
  assert.equal(quote.total,200000); assert.equal(quote.available,true);
  assert.equal(kitQuote(items, products.map(p=>p._id==='a'?{...p,pricePaise:150000}:p)).total,230000);
  assert.equal(kitQuote(items,products,[{ product:products[1],quantity:1 }]).available,false);
  assert.equal(kitQuote(items,products.slice(0,1)).total,null);
});
test('templates only select available real catalogue products and report missing types', () => {
  const kit = makeTemplate(kitTemplates[0],products);
  assert.deepEqual(kit.products.map(p=>p._id),['a','b']);
  assert.deepEqual(kit.missing,['Headphones or earbuds','Laptop bag']);
  assert.equal(kit.budget,'2000');
});
test('save payload contains no client supplied price or owner and rejects invalid drafts', () => {
  const draft={ name:' Work ', description:'Desk', amount:'2000', items, isPublic:false };
  assert.deepEqual(kitPayload(draft),{name:'Work',description:'Desk',budgetPaise:200000,productIds:['a','b'],isPublic:false});
  assert.equal(kitPayload({...draft,amount:'0'}),null);
  assert.equal(kitPayload({...draft,items:[]}),null);
  assert.equal(kitPayload({...draft,name:' '}),null);
});
test('sign-in and preview requests retain kit destinations without introducing external redirects',()=>{
  assert.equal(accountReturnPath({pathname:'/kit/studio',search:'?edit=abc'}),'/kit/studio?edit=abc');
  assert.equal(accountReturnPath({pathname:'/kit/mine'}),'/kit/mine');
  assert.equal(accountReturnPath({pathname:'/kit/elsewhere'}),'/profile');
  assert.equal(routePreviewApiRequest({url:'/kits/public',params:{page:2}}).params.path,'/kits/public');
});
