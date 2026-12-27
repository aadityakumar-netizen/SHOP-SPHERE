import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOG_PAGE_SIZE, DEFAULT_CATALOG_STATE, MAX_ADVANCED_RESULTS, NarrowCatalogError, filterCount,
  loadDiscoveryPage, paginationItems, parsePrice, priceInput, readCatalogState, serverCatalogParams, validatePriceRange, writeCatalogState } from '../src/utils/catalogDiscovery.js';
const state = patch => ({ ...DEFAULT_CATALOG_STATE, ...patch });
const product = (id, pricePaise, rating) => ({ _id:String(id), pricePaise, rating });
function fixtures(items) {
  const calls = [];
  return { calls, get: async (params, options) => {
    calls.push({ params,options });
    const {page,limit}=params;
    return { products:items.slice((page-1)*limit,page*limit), totalProducts:items.length, totalPages:Math.ceil(items.length/limit)||1 };
  }};
}
test('price inputs convert exactly to integer paise and reject invalid or reversed ranges', () => {
  assert.equal(parsePrice('1999.99'),199999);
  assert.equal(parsePrice('0.01'),1);
  assert.equal(parsePrice('0'),0);
  assert.equal(priceInput(199999),'1999.99');
  for(const amount of ['-1','1e4','100000000','1.234','₹1,000','1.','',null]) assert.equal(parsePrice(amount),null);
  assert.deepEqual(validatePriceRange('', '1200'),{min:null,max:120000});
  assert.ok(validatePriceRange('200','100').error);
  assert.ok(validatePriceRange('abc','').error);
});
test('catalog filters, sort, view and page round trip in a shareable URL', () => {
  const input=state({search:'C++ & headphones',category:'Audio',stock:true,min:10001,max:950000,rating:4.5,sort:'price-desc',view:'list',page:3});
  const params=writeCatalogState(input);
  assert.deepEqual(readCatalogState(new URLSearchParams(params.toString())),input);
  assert.equal(filterCount(input),5);
  assert.equal(writeCatalogState(DEFAULT_CATALOG_STATE).toString(),'');
});
test('malformed URL values fail to safe defaults and reversed prices are ignored', () => {
  assert.deepEqual(readCatalogState(new URLSearchParams('category=ALL&rating=99&sort=bad&inStock=yes&minPrice=99&maxPrice=1&view=bad&page=-5')),DEFAULT_CATALOG_STATE);
});
test('literal search escapes backend regex metacharacters and keeps existing query allowlist', () => {
  assert.deepEqual(serverCatalogParams(state({ search:'  C++ [x].*  ',category:'Audio (new)',stock:true,sort:'rating' })),{ search:'C\\+\\+ \\[x\\]\\.\\*',category:'Audio \\(new\\)',sort:'rating',inStockOnly:true,searchMode:'smart' });
});
test('normal discovery uses one server page with supported filters and never fetches all products', async () => {
  const f=fixtures(Array.from({length:36},(_,i)=>product(i,i*100,4)));
  const ctrl=new AbortController();const result=await loadDiscoveryPage(f.get,state({page:2,search:'headphones',category:'Audio',stock:true,sort:'rating'}),ctrl.signal);
  assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].params,{search:'headphones',category:'Audio',sort:'rating',inStockOnly:true,searchMode:'smart',page:2,limit:12});
  assert.equal(f.calls[0].options.signal,ctrl.signal);assert.equal(result.products[0]._id,'12');assert.equal(result.totalProducts,36);assert.equal(result.totalPages,3);
});
test('price and rating filters consider all candidate pages, respect inclusive integer paise and paginate matching results', async () => {
  const items=Array.from({length:77},(_,i)=>product(i,i<50?9900:10000+i, i%2===0?4.5:3));
  const f=fixtures(items);
  const result=await loadDiscoveryPage(f.get,state({min:10050,max:10076,rating:4.5,page:2,sort:'price-asc'}));
  assert.equal(f.calls.length,2);assert.deepEqual(f.calls.map(x=>[x.params.page,x.params.limit,x.params.sort]),[[1,50,'name-asc'],[2,50,'name-asc']]);
  assert.equal(result.totalProducts,14);assert.equal(result.totalPages,2);assert.deepEqual(result.products.map(x=>x._id),['74','76']);
  assert.equal(CATALOG_PAGE_SIZE,12);
});
test('advanced results sort complete candidates, exclude invalid prices and missing ratings', async () => {
  const f=fixtures([product(2,10000,4.8),product(1,50000,4.5),product(3,10000,null),product(4,NaN,5)]);
  const result=await loadDiscoveryPage(f.get,state({min:10000,max:50000,rating:4,sort:'price-desc'}));
  assert.deepEqual(result.products.map(x=>x._id),['1','2']);assert.equal(result.totalProducts,2);
});
test('advanced filter stops after initial response above its bound rather than silently omitting results', async () => {
  const f=fixtures(Array.from({length:MAX_ADVANCED_RESULTS+1},(_,i)=>product(i,10000,4)));
  await assert.rejects(loadDiscoveryPage(f.get,state({rating:4})),NarrowCatalogError);assert.equal(f.calls.length,1);
});
test('changed, duplicated, or truncated pages fail instead of displaying misleading counts', async () => {
  await assert.rejects(loadDiscoveryPage(async ({page})=>({products:[product(1,100,4)],totalPages:2,totalProducts:page===1?51:52}),state({rating:4})),/catalogue changed/);
  await assert.rejects(loadDiscoveryPage(async ()=>({products:[product(1,100,4)],totalPages:2,totalProducts:51}),state({rating:4})),/catalogue changed/);
  await assert.rejects(loadDiscoveryPage(async ()=>({products:[],totalPages:1,totalProducts:1}),state({rating:4})),/catalogue changed/);
});
test('aborted requests never load more pages or return stale results', async () => {
  const ctrl=new AbortController();let requests=0;
  const get=async()=>{requests++;ctrl.abort();return {products:[],totalPages:2,totalProducts:51};};
  await assert.rejects(loadDiscoveryPage(get,state({rating:4}),ctrl.signal),{name:'AbortError'});assert.equal(requests,1);
});
test('pagination stays bounded with ellipses for very large catalogues',()=>{
  assert.deepEqual(paginationItems(2,4),[1,2,3,4]);
  assert.deepEqual(paginationItems(50,100),[1,'gap-49',49,50,51,'gap-100',100]);
  assert.ok(paginationItems(500000,1000000).length<=7);
});

test('advanced rating order is deterministic even when many products tie', async () => {
  const f=fixtures([product('b',10000,4.5),product('c',10000,5),product('a',10000,4.5)]);
  const result=await loadDiscoveryPage(f.get,state({rating:4,sort:'rating'}));
  assert.deepEqual(result.products.map(p=>p._id),['c','a','b']);
});

test('search defaults to relevance but explicit sorts survive URL round trips',()=>{
  const s=readCatalogState(new URLSearchParams('search=headphons'));
  assert.equal(s.sort,'relevance');
  assert.equal(writeCatalogState(s).toString(),'search=headphons');
  assert.equal(readCatalogState(writeCatalogState({...s,sort:'newest'})).sort,'newest');
  assert.equal(readCatalogState(new URLSearchParams('sort=relevance')).sort,'newest');
});
test('advanced price filtering preserves ranked order across the complete search result',async()=>{
  const f=fixtures([product('z',2100,4),product('a',1500,4),product('b',3300,4)]);
  const result=await loadDiscoveryPage(f.get,state({search:'headphons',sort:'relevance',max:2500}));
  assert.equal(f.calls[0].params.searchMode,'smart');
  assert.equal(f.calls[0].params.sort,'relevance');
  assert.deepEqual(result.products.map(p=>p._id),['z','a']);
});
