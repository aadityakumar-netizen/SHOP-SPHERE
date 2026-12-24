import assert from 'node:assert/strict';
import test from 'node:test';
import { getPurchaseState, productFacts, productLoadFailure } from '../src/utils/productDetails.js';
const product = { _id:'p', stock:12, pricePaise:199999 };
const item = (id,quantity) => ({ product:{_id:id},quantity });
test('detail purchase state uses integer paise and retains the ten-per-add cap', ()=>{
  const result=getPurchaseState(product,[],100);
  assert.deepEqual(result,{ stock:12,validPrice:true,inCart:0,remaining:12,maxQuantity:10,quantity:10,subtotal:1999990,canPurchase:true });
  assert.equal(getPurchaseState(product,[],3).subtotal,599997);
});
test('remaining stock accounts only for this same product and clamps existing selection',()=>{
  const result=getPurchaseState(product,[item('other',100),item('p',10)],7);
  assert.equal(result.inCart,10);assert.equal(result.maxQuantity,2);assert.equal(result.quantity,2);assert.equal(result.subtotal,399998);
});
test('already-full and oversold local carts have no addable quantity',()=>{
  for(const count of [12,15]) {
    const result=getPurchaseState(product,[item('p',count)],3);
    assert.equal(result.remaining,0);assert.equal(result.quantity,0);assert.equal(result.canPurchase,false);
  }
});
test('zero or malformed stock and invalid price fail closed',()=>{
  for(const stock of [0,-1,1.5,undefined,NaN]) assert.equal(getPurchaseState({...product,stock}).canPurchase,false);
  for(const pricePaise of [0,-1,100.5,null,undefined,NaN,'100']) assert.equal(getPurchaseState({...product,pricePaise}).canPurchase,false);
  assert.equal(getPurchaseState({...product,pricePaise:100}).canPurchase,true);
  assert.equal(getPurchaseState({...product,pricePaise:Number.MAX_SAFE_INTEGER},[],2).canPurchase,false);
});
test('invalid selection is safely normalized without affecting another product',()=>{
  for(const q of [0,-3,1.7,'2',NaN]) assert.equal(getPurchaseState(product,[],q).quantity,1);
  assert.equal(getPurchaseState({...product,_id:'new',stock:1},[item('p',12)],10).quantity,1);
});
test('facts display only actual nonempty scalar data and no duplicate labels',()=>{
  assert.deepEqual(productFacts({category:'Audio',brand:'Example',attributes:{Category:'fake override',Battery:'40 hours',Weight:250,Empty:' ',Nested:{value:'x'}}}),[['Category','Audio'],['Brand','Example'],['Battery','40 hours'],['Weight','250']]);
  assert.deepEqual(productFacts({category:'Audio',brand:'',attributes:null}),[['Category','Audio']]);
  assert.deepEqual(productFacts(null),[]);
});
test('404 is distinguished from network and protected-preview outages without raw errors',()=>{
  assert.equal(productLoadFailure({response:{status:404}}).missing,true);
  for(const status of [401,502,503,500]) {
    const failure=productLoadFailure({response:{status},message:'secret'});
    assert.equal(failure.missing,false);assert.ok(!failure.message.includes('secret'));
  }
  assert.equal(productLoadFailure(new Error('network')).missing,false);
});
