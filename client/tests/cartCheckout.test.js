import test from 'node:test';
import assert from 'node:assert/strict';
import {cartRequest,parseCartQuote,reviewCartLine,applyCartQuantity,validateDelivery,checkoutPayload,checkoutWasAttempted,markCheckoutAttempt,forgetCheckoutAttempt,ATTEMPT_STORAGE_KEY} from '../src/utils/cartCheckout.js';
const id='123456789012345678901234', other='abcdefabcdefabcdefabcdef';
const item=(key=id,qty=2)=>({product:{_id:key,pricePaise:10000,stock:8,name:'Test item'},quantity:qty});
const req=cartRequest([item()]);
const address={fullName:' Test Person ',phone:'9876543210',street:'Fixture Road',city:'Test City',state:'UP',postalCode:'123456'};
function response(stock=8,price=12000){
 const valid=stock>=2;return {success:valid,isValid:valid,items:[{product:{id,pricePaise:price,stock},quantity:2,lineTotalPaise:price*2,isStockSufficient:valid}],stockErrors:valid?[]:[{productId:id}],subtotalPaise:price*2,shippingPaise:0,totalAmountPaise:price*2};
}
test('cart validation request is deterministic and omits snapshots',()=>assert.deepEqual(cartRequest([item(other),item()]),[{productId:id,quantity:2},{productId:other,quantity:2}]));
test('invalid, duplicate and non-integer lines fail closed',()=>{for(const items of [[item('bad')],[item(id,0)],[item(id,.5)],[item(),item()]])assert.equal(cartRequest(items),null);});
test('current price is used without mutating saved cart',()=>{const saved=item();const quote=parseCartQuote(response(),req);const line=reviewCartLine(saved,quote);assert.equal(line.pricePaise,12000);assert.equal(line.lineTotalPaise,24000);assert.equal(line.priceChanged,true);assert.equal(saved.product.pricePaise,10000);assert.equal(quote.valid,true);});
test('stock reduction enables an explicit decrease, not a silent cart rewrite',()=>{const quote=parseCartQuote(response(1),req);const line=reviewCartLine(item(),quote);assert.equal(line.insufficient,true);assert.equal(line.canIncrease,false);assert.equal(applyCartQuantity([item()],id,1,line.live)[0].quantity,1);assert.equal(applyCartQuantity([item()],id,3,line.live)[0].quantity,2);});
test('stock zero never creates a zero-quantity line',()=>{const live=parseCartQuote(response(0),req).lines.get(id);assert.equal(applyCartQuantity([item()],id,3,live)[0].quantity,2);assert.equal(applyCartQuantity([item()],id,1,live)[0].quantity,1);});
test('missing product invalidates complete total',()=>{const quote=parseCartQuote({success:false,isValid:false,items:[],stockErrors:[{productId:id}],subtotalPaise:0,shippingPaise:0,totalAmountPaise:0},req);assert.equal(quote.complete,false);assert.equal(reviewCartLine(item(),quote).lineTotalPaise,null);});
test('foreign, stale, inconsistent or incomplete responses rejected',()=>{for(const bad of [{...response(),totalAmountPaise:1},{...response(),items:[]},{...response(),items:[{...response().items[0],quantity:3}]},{...response(),stockErrors:[{productId:other}]},{...response(),success:false}])assert.throws(()=>parseCartQuote(bad,req));});
test('unverified saved price/stock is not labelled as current',()=>assert.equal(reviewCartLine(item(),null).stockConfirmed,false));
test('quantity update uses fresh stock to allow increase and stores current price',()=>{const updated=applyCartQuantity([item(id,2)],id,3,{id,stock:9,pricePaise:15000});assert.equal(updated[0].quantity,3);assert.equal(updated[0].product.pricePaise,15000);});
test('delivery validates mandatory fields, phone and PIN and trims',()=>{assert.equal(validateDelivery(address).address.fullName,'Test Person');const invalid=validateDelivery({...address,phone:'123',postalCode:'abc',street:' '});assert.equal(invalid.valid,false);assert.deepEqual(Object.keys(invalid.errors).sort(),['phone','postalCode','street']);});
test('checkout supports existing payment choices and sends no pricing or card data',()=>{for(const method of ['razorpay','cod','demo-card','demo-netbanking','demo-wallet']){const p=checkoutPayload([item()],address,method);assert.deepEqual(p.items,req);assert.equal(p.paymentMethod,method.startsWith('demo-')?'demo':method);assert.equal(p.demoPaymentMethod,method.startsWith('demo-')?method.slice(5):undefined);assert.equal(p.shippingAddress.fullName,'Test Person');}assert.equal(checkoutPayload([item()],address,'anything'),null);});
test('retry reference persists without PII and only matching reference clears',()=>{const values=new Map();const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};markCheckoutAttempt(storage,'opaque-key');assert.deepEqual([...values],[[ATTEMPT_STORAGE_KEY,'opaque-key']]);assert.equal(checkoutWasAttempted(storage,'opaque-key'),true);forgetCheckoutAttempt(storage,'different-key');assert.equal(values.size,1);forgetCheckoutAttempt(storage,'opaque-key');assert.equal(values.size,0);});
test('blocked storage does not crash retry helpers',()=>{const storage={getItem(){throw Error()},setItem(){throw Error()}};assert.equal(checkoutWasAttempted(storage,'key'),false);markCheckoutAttempt(storage,'key');forgetCheckoutAttempt(storage,'key');});
test('verified checkout includes the server-quoted price as a precondition',()=>{
  const quote=parseCartQuote(response(8,7500),req);
  const payload=checkoutPayload([item()],address,'cod',quote);
  assert.deepEqual(payload.items,[{productId:id,quantity:2,expectedPricePaise:7500}]);
  assert.equal(item().product.pricePaise,10000);
});
