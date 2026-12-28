/**
 * Bounded, reproducible HTTP load test. No external URL/credentials accepted.
 * Uses the real Express app and a freshly provisioned loopback MongoDB fixture.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { availableParallelism } from 'node:os';

assert.equal(process.argv.length, 2, 'This runner accepts no target URL or other arguments.');
assert.ok(!existsSync(new URL('../.env', import.meta.url)),
  'Use a clean checkout without server/.env. The file was not read.');
const allowed = ['PATH','Path','HOME','USERPROFILE','SystemRoot','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL',
  'MONGOMS_SYSTEM_BINARY','MONGOMS_DOWNLOAD_DIR'];
for (const key of Object.keys(process.env)) if (!allowed.includes(key)) delete process.env[key];
Object.assign(process.env, {
  NODE_ENV:'test', JWT_SECRET:randomUUID()+randomUUID(),
  RECOMMENDATION_GUEST_SECRET:randomUUID()+randomUUID(),
  MONGODB_URI:'mongodb://127.0.0.1:1/shopsphere_load_guard',
  MONGOMS_VERSION:'7.0.24', MONGOMS_MD5_CHECK:'true',
  RAZORPAY_KEY_ID:'', RAZORPAY_KEY_SECRET:'', RAZORPAY_WEBHOOK_SECRET:'',
  RESEND_API_KEY:'', EMAIL_FROM:'', CLIENT_URL:'http://127.0.0.1:5173',
  NO_PROXY:'127.0.0.1,localhost,::1', no_proxy:'127.0.0.1,localhost,::1',
});

const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
const { default: mongoose } = await import('mongoose');
const fixture = { products:240, users:30, interactions:600 };
const stages = [{ concurrency:1, requests:24 },{ concurrency:6, requests:72 },{ concurrency:50, requests:156 }];
const requestBudget = 300; // actual API per-IP limit; no spoofed proxy headers
const categories = ['Accessories','Audio','Electronics','Photography','Wearables'];
const labels = ['catalogue','categories','search','product','recommendations','cart'];
const round = n => Number(n.toFixed(2));
function metrics(samples) {
  const sorted = samples.map(s=>s.ms).sort((a,b)=>a-b);
  const percentile = p=>round(sorted[Math.ceil(sorted.length*p)-1]);
  return { requests:samples.length, p50Ms:percentile(.5), p95Ms:percentile(.95),
    p99Ms:percentile(.99), maxMs:round(sorted.at(-1)) };
}

let fixtureDb, server, base, requestCount=0, productQueries=0;
const realFetch=globalThis.fetch;
// Also protect app-side fetch calls, not just the load generator.
globalThis.fetch=(input,options)=>{
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  assert.ok(base && url.origin===new URL(base).origin,
    'External HTTP is forbidden in the load fixture.');
  return realFetch(input,{...options,redirect:'error'});
};

async function call(path, options={}, expected=200) {
  assert.ok(path.startsWith('/api/v1/')&&!path.includes('://')&&!path.startsWith('//'));
  requestCount++;
  const started=performance.now();
  const response=await fetch(base+path,{...options,signal:AbortSignal.timeout(10000)});
  const data=await response.json();
  const ms=performance.now()-started;
  assert.equal(response.status,expected,`${options.method||'GET'} ${path.split('?')[0]} returned unexpected HTTP status`);
  return {data,ms};
}
function checkProducts(list,expectedPrice) {
  assert.ok(Array.isArray(list)&&list.length>0);
  for(const product of list){
    assert.equal(product.pricePaise,expectedPrice.get(String(product._id)));
    assert.equal(product.stock,20);
    assert.equal(product.isActive,true);
  }
}
function cartRequest(items){return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})};}

try {
  fixtureDb=await MongoMemoryReplSet.create({binary:{version:'7.0.24',checkMD5:true},
    replSet:{count:1,ip:'127.0.0.1',args:process.platform==='win32'?[]:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});
  const name='shopsphere_load_'+randomUUID().replaceAll('-','');
  const uri=fixtureDb.getUri(name);
  assert.match(uri,/^mongodb:\/\/127\.0\.0\.1:\d+\/shopsphere_load_[a-f0-9]{32}(?:\?|$)/);
  process.env.MONGODB_URI=uri;
  const [{default:app},{default:Product},{default:User},{default:UserInteraction},{default:Order}]=await Promise.all([
    import('../src/app.js'),import('../src/models/Product.js'),import('../src/models/User.js'),
    import('../src/models/UserInteraction.js'),import('../src/models/Order.js')]);
  await mongoose.connect(uri,{monitorCommands:true});
  assert.equal(mongoose.connection.name,name);
  assert.equal(mongoose.connection.host,'127.0.0.1');
  mongoose.connection.getClient().on('commandStarted',e=>{
    if(e.databaseName===name&&e.commandName==='find'&&e.command.find==='products')productQueries++;
  });
  await Promise.all([Product.init(),User.init(),UserInteraction.init(),Order.init()]);
  const products=await Product.insertMany(Array.from({length:fixture.products},(_,i)=>{
    const category=categories[i%categories.length];
    return {name:category==='Audio'?`Wireless Headphones ${i}`:`${category} Gear ${i}`,slug:'load-product-'+i,
      category,brand:'Fixture',tags:category==='Audio'?['audio','wireless','headphones']:['gear'],
      description:'Reliable everyday technology and accessories with wireless convenience.',
      pricePaise:100000+i*100,imageUrl:'/fixture.jpg',stock:20,rating:4.5,numReviews:10};
  }));
  const users=await User.insertMany(Array.from({length:fixture.users},(_,i)=>({name:'Fixture Shopper '+i,
    email:`load-${i}@example.invalid`,passwordHash:'not-a-real-password'})));
  await UserInteraction.insertMany(Array.from({length:fixture.interactions},(_,i)=>{
    const product=products[(i*13)%products.length];
    return {user:users[i%users.length]._id,eventType:i%3?'view':'add_to_cart',product:product._id,
      category:product.category,dedupeKey:'load-'+i,createdAt:new Date(Date.now()-i*60000)};
  }));
  // Test data only: no test orders, payments, Redis, queue or email calls.
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
  const price=new Map(products.map(p=>[p.id,p.pricePaise]));
  const tokens=users.map(u=>u.generateAuthToken());
  const items=products.slice(0,12).map(p=>({productId:p.id,quantity:2}));
  const subtotal=items.reduce((sum,item)=>sum+price.get(item.productId)*item.quantity,0);
  const quoteCheck=data=>{
    assert.equal(data.success,true);assert.equal(data.isValid,true);assert.equal(data.items.length,items.length);
    assert.equal(data.subtotalPaise,subtotal);assert.equal(data.totalAmountPaise,subtotal+data.shippingPaise);
    for(const row of data.items){assert.equal(row.product.pricePaise,price.get(String(row.product.id)));
      assert.equal(row.product.stock,20);assert.equal(row.quantity,2);assert.equal(row.lineTotalPaise,row.quantity*row.product.pricePaise);
      assert.equal(row.isStockSufficient,true);}
  };
  // Check query efficiency independently from concurrent traffic.
  const before=productQueries;
  const {data:quote}=await call('/api/v1/orders/validate-cart',cartRequest(items));quoteCheck(quote);
  const cartFinds=productQueries-before;
  const {data:health}=await call('/api/v1/health');assert.equal(health.database.status,'connected');
  assert.equal(health.razorpayConfigured,false);assert.equal(health.backgroundJobsConfigured,false);

  // Duplicate, insufficient and missing item coverage; a changed price must be observed live.
  const changed=products[0];const old=changed.pricePaise;
  await Product.updateOne({_id:changed._id},{$set:{pricePaise:old+500,stock:1}});
  const missing=new mongoose.Types.ObjectId().toString();
  const {data:edge}=await call('/api/v1/orders/validate-cart',cartRequest([
    {productId:changed.id,quantity:1},{productId:changed.id,quantity:1},{productId:missing,quantity:1}
  ]));
  assert.equal(edge.isValid,false);assert.equal(edge.items.length,1);assert.equal(edge.items[0].quantity,2);
  assert.equal(edge.items[0].product.pricePaise,old+500);assert.equal(edge.stockErrors.length,2);
  assert.equal(edge.subtotalPaise,2*(old+500));
  await Product.updateOne({_id:changed._id},{$set:{pricePaise:old,stock:20}});
  // The batch lookup must not bypass catalogue visibility or a running sale.
  const inactive=products[1], sale=products[2];
  await Product.updateOne({_id:inactive._id},{$set:{isActive:false}});
  await Product.updateOne({_id:sale._id},{$set:{flashSale:{pricePaise:9900,limit:4,remaining:4,endsAt:new Date(Date.now()+60000)}}});
  const {data:saleQuote}=await call('/api/v1/orders/validate-cart',cartRequest([
    {productId:inactive.id,quantity:1},{productId:sale.id,quantity:2},
  ]));
  assert.equal(saleQuote.isValid,false);assert.equal(saleQuote.items.length,1);assert.equal(saleQuote.stockErrors.length,1);
  assert.equal(saleQuote.items[0].product.pricePaise,9900);assert.equal(saleQuote.items[0].product.stock,4);
  assert.equal(saleQuote.subtotalPaise,19800);
  await Product.updateOne({_id:inactive._id},{$set:{isActive:true}});
  await Product.updateOne({_id:sale._id},{$unset:{flashSale:''}});

  async function workload(i){
    const kind=labels[i%labels.length], p=products[i%products.length];
    let response;
    switch(kind){
      case 'catalogue':
        response=await call('/api/v1/products?limit=12&page='+((i%10)+1));
        assert.equal(response.data.totalProducts,fixture.products);checkProducts(response.data.products,price);break;
      case 'categories':
        response=await call('/api/v1/products/categories');
        assert.deepEqual(response.data.categories,categories);assert.equal(response.data.cacheStatus,'bypass');break;
      case 'search':
        response=await call('/api/v1/products?searchMode=smart&search=headphons&category=Audio&limit=12');
        assert.equal(response.data.searchEngine,'smart-v1');assert.equal(response.data.cacheStatus,'bypass');
        checkProducts(response.data.products,price);assert.ok(response.data.products.every(p=>p.category==='Audio'));break;
      case 'product':
        response=await call('/api/v1/products/'+p.id);
        assert.equal(String(response.data.product._id),p.id);checkProducts([response.data.product],price);break;
      case 'recommendations':
        // Rotate distinct authenticated users independently of endpoint index.
        response=await call('/api/v1/recommendations/personalized?limit=6',{headers:{Authorization:'Bearer '+tokens[Math.floor(i/6)%tokens.length]}});
        assert.notEqual(response.data.basis,'degraded_fallback');
        checkProducts(response.data.items.map(item=>item.product),price);break;
      case 'cart':
        response=await call('/api/v1/orders/validate-cart',cartRequest(items));quoteCheck(response.data);break;
    }
    assert.equal(response.data.success,true);
    return {kind,ms:response.ms};
  }
  // One request per route to warm the app/connection; excluded from timings.
  for(let i=0;i<labels.length;i++)await workload(i);
  const all=[], stageResults=[];
  for(const stage of stages){
    const samples=[];let cursor=0;
    const start=performance.now();
    // Drain all in-flight workers before propagating a failed assertion.
    const outcomes=await Promise.allSettled(Array.from({length:stage.concurrency},async()=>{
      while(cursor<stage.requests){const i=cursor++;samples.push(await workload(i));}
    }));
    for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;
    const elapsed=performance.now()-start;
    const result={...stage,...metrics(samples),elapsedMs:round(elapsed),requestsPerSecond:round(samples.length*1000/elapsed),
      unexpectedErrors:0};
    stageResults.push(result);all.push(...samples);
    console.log('Stage:',JSON.stringify(result));
    // Generous local/CI guardrail, not a production SLA or comparative benchmark.
    assert.ok(result.p95Ms<3000,'Local p95 regression guardrail exceeded (3 seconds)');
  }
  const routes=Object.fromEntries(labels.map(label=>[label,metrics(all.filter(s=>s.kind===label))]));

  // Prove the actual rate limiter stays enabled. No relaxing limits for tests.
  assert.ok(requestCount<requestBudget);
  while(requestCount<requestBudget)await call('/api/v1/health');
  const denied=await Promise.all(Array.from({length:12},()=>call('/api/v1/products',{},429)));
  assert.ok(denied.every(v=>v.data.success===false));
  assert.equal(await Order.countDocuments(),0);
  assert.equal(await Product.countDocuments({stock:20}),fixture.products);
  assert.equal(await UserInteraction.countDocuments(),fixture.interactions);
  const report={runtime:{node:process.version,platform:process.platform,parallelism:availableParallelism()},fixture,
    workloadRequests:all.length,stages:stageResults,routes,cartDistinctItems:items.length,cartProductFindCommands:cartFinds,
    rateLimit:{allowed:requestBudget,rejected:denied.length},unexpectedErrors:0,
    stockIntegrity:true,ordersCreated:0};
  console.log('LOAD_REPORT '+JSON.stringify(report));
  assert.equal(cartFinds,1,'Cart product hydration should use one MongoDB find.');
  console.log('PASS: bounded local HTTP workload, response correctness, pricing, stock, rate-limit behavior and batch cart lookup');
}finally{
  globalThis.fetch=realFetch;
  if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
  await mongoose.disconnect();
  await fixtureDb?.stop();
}
