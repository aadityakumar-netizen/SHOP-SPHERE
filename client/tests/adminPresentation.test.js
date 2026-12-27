import test from 'node:test';
import assert from 'node:assert/strict';
import { adminBreakdown, adminError, matchesAdminOrder, matchesInventory, permittedOrderTransitions, productDraft,
  readAdminList, readAdminPage, readAdminStats, readRecentOrderActivity, recentOrderBuckets, stockPresentation, validateProductDraft } from '../src/utils/adminPresentation.js';
const id=i=>i.toString(16).padStart(24,'0');
const products=Array.from({length:73},(_,i)=>({_id:id(i+1),name:'Product '+i,category:i===70?'Audio.*':'Accessories',stock:i===70?2:10,isActive:i!==71}));
function source(items,type='products'){
  const totalKey=type==='orders'?'totalOrders':'totalProducts';
  return async (page,size)=>({success:true,[type]:items.slice((page-1)*size,page*size),[totalKey]:items.length,totalPages:Math.max(1,Math.ceil(items.length/size)),currentPage:page});
}
const order=(i,date,fields={})=>({_id:id(i),createdAt:date,orderItems:[{name:'Fixture item',quantity:1}],orderStatus:'placed',paymentStatus:'pending',paymentMethod:'cod',totalAmountPaise:12345,...fields});
test('only forward legal fulfillment transitions, no cancellation of paid orders',()=>{
  assert.deepEqual(permittedOrderTransitions({orderStatus:'placed',paymentStatus:'pending'}),['processing','cancelled']);
  assert.deepEqual(permittedOrderTransitions({orderStatus:'processing',paymentStatus:'paid'}),['shipped']);
  assert.deepEqual(permittedOrderTransitions({orderStatus:'shipped'}),['delivered']);
  for(const state of ['cancelled','delivered','unknown'])assert.deepEqual(permittedOrderTransitions({orderStatus:state}),[]);
});
test('stock filters count active records only; literal search is not regex',()=>{
  assert.equal(stockPresentation({stock:5}).key,'low');
  assert.equal(stockPresentation({stock:0}).key,'out');
  assert.equal(stockPresentation({stock:8,isActive:false}).key,'archived');
  assert.equal(stockPresentation({stock:-1}).key,'unknown');
  assert.equal(products.filter(p=>matchesInventory(p,{search:'.*',stock:'low'})).length,1);
  assert.equal(matchesAdminOrder(order(5,'2026-12-24T00:00:00Z',{user:{name:'Shopper'}}),'shopper'),true);
});
test('server pagination plus complete bounded search matches across pages',async()=>{
  const all=await readAdminList({fetchPage:source(products),type:'products',page:4});
  assert.equal(all.total,73);assert.equal(all.items.length,13);
  const result=await readAdminList({fetchPage:source(products),type:'products',page:1,filter:p=>matchesInventory(p,{stock:'low'})});
  assert.equal(result.total,1);assert.equal(result.items[0]._id,id(71));
  const clamped=await readAdminList({fetchPage:source(products),type:'products',page:5});
  assert.equal(clamped.page,4);
});
test('oversized, inconsistent or cancelled scans do not return fabricated matches',async()=>{
  const big=Array.from({length:501},(_,i)=>({_id:id(i),name:'test'}));
  await assert.rejects(readAdminList({fetchPage:source(big),type:'products',filter:()=>true}),{code:'SCAN_LIMIT'});
  const fetch=source(products);
  await assert.rejects(readAdminList({type:'products',filter:()=>true,fetchPage:async(page,size)=>page===2?{...(await fetch(page,size)),products:products.slice(0,23)}:fetch(page,size)}),/changed/);
  assert.throws(()=>readAdminPage({success:true,products:[],totalProducts:2,totalPages:1,currentPage:1},'products',1,20),/changed/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(readAdminList({fetchPage:fetch,type:'products',signal:controller.signal}),/cancelled/);
});
test('product editor validates exact paise and only updates changed fields',()=>{
  const p={name:'Fixture',category:'Audio',pricePaise:1000,stock:12,imageUrl:'https://example.invalid/photo.png',description:'Description'};
  const draft=productDraft(p);
  assert.deepEqual(validateProductDraft({...draft,priceRupees:'10.01'},p),{payload:{pricePaise:1001}});
  for(const changes of [{priceRupees:'1.001'},{priceRupees:'0.99'},{stock:'2.5'},{stock:'-1'},{imageUrl:'javascript:alert(1)'},{name:' '}])assert.ok(validateProductDraft({...draft,...changes},p).error);
  assert.deepEqual(validateProductDraft(draft,p),{payload:{}});
  assert.equal(validateProductDraft(draft).payload.stock,12);
});
test('financial and stock metrics use actual values, inconsistent stock is flagged',()=>{
  const stats={revenuePaise:0,totalOrders:0,totalCustomers:0,statusCounts:{placed:0,processing:0,shipped:0,delivered:0,cancelled:0},inventory:{totalProducts:6,lowStockProducts:2,outOfStockProducts:1}};
  assert.equal(readAdminStats({success:true,stats}),stats);assert.equal(adminBreakdown(stats).stockRows[0].count,3);
  assert.equal(adminBreakdown({...stats,inventory:{...stats.inventory,totalProducts:2}}).inventoryConsistent,false);
  assert.throws(()=>readAdminStats({success:true,stats:{...stats,revenuePaise:-1}}));
  assert.equal(adminError({status:403}),'Administrator access is required.');
});
test('seven day activity uses India date boundaries, actual order counts and paid non-demo amounts',async()=>{
  const now=new Date('2026-12-24T19:00:00Z');
  const dates=recentOrderBuckets(now);
  assert.equal(dates[6].key,'2026-12-25');assert.equal(dates[0].key,'2026-12-19');
  const data=[order(1,'2026-12-24T19:00:00Z',{paymentStatus:'paid',paymentMethod:'razorpay'}),
    order(2,'2026-12-24T18:29:00Z',{paymentStatus:'paid',paymentMethod:'demo'}),
    order(3,'2026-12-18T00:00:00Z',{paymentStatus:'paid'})];
  const result=await readRecentOrderActivity(source(data,'orders'),undefined,now);
  assert.equal(result[6].orders,1);assert.equal(result[6].paidPaise,12345);
  assert.equal(result[5].orders,1);assert.equal(result[5].paidPaise,0);
  assert.equal(result.reduce((s,d)=>s+d.orders,0),2);
});
