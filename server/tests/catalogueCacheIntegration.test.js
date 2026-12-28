import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';

test('catalogue HTTP integration: cache hits, fresh pricing and stock, auth, admin invalidation and outage fallback', async t => {
  const db=await MongoMemoryReplSet.create({replSet:{count:1,args:process.platform==='win32'?[]:
    ['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});
  let server, offline=false;
  const realFetch=globalThis.fetch, redis=new Map(), commands=[];
  t.after(async()=>{globalThis.fetch=realFetch;if(server)await new Promise(r=>server.close(r));await mongoose.disconnect();await db.stop()});
  Object.assign(process.env,{
    VERCEL:'1',VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',NODE_ENV:'test',
    MONGODB_URI:db.getUri('catalogue_cache_fixture'),JWT_SECRET:randomUUID(),
    KV_REST_API_URL:'https://redis-fixture.invalid',KV_REST_API_TOKEN:'fixture',
    RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',RAZORPAY_WEBHOOK_SECRET:'',RESEND_API_KEY:'',EMAIL_FROM:'',
  });
  globalThis.fetch=async (url,options)=>{
    if(String(url)==='https://redis-fixture.invalid'){
      assert.equal(options.headers.Authorization,'Bearer fixture');
      const [op,key,value]=JSON.parse(options.body);commands.push(op);
      if(offline)throw Error('simulated quota exhausted');
      if(op==='MGET')return {ok:true,json:async()=>({result:[redis.get(key)??null,redis.get(value)??null]})};
      if(op==='SET'){redis.set(key,value);return {ok:true,json:async()=>({result:'OK'})}}
      throw Error('Invalid fixture command');
    }
    assert.ok(String(url).startsWith('http://127.0.0.1:'));return realFetch(url,options);
  };
  const {default:app}=await import('../src/app.js');
  const {default:Product}=await import('../src/models/Product.js');
  const {default:User}=await import('../src/models/User.js');
  const {default:Order}=await import('../src/models/Order.js');
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Product.init(),User.init(),Order.init()]);
  const admin=await User.create({name:'Cache Admin',email:'cache-admin@example.invalid',passwordHash:'fixture',role:'admin'});
  const token=admin.generateAuthToken();
  const item=await Product.create({name:'Wireless Headphones',category:'Audio',description:'Bluetooth sound',
    pricePaise:200000,stock:5,imageUrl:'/test.jpg'});
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/v1';
  async function call(path,method='GET',body,auth){
    const response=await fetch(base+path,{method,headers:{
      ...(body?{'content-type':'application/json'}:{}),...(auth?{authorization:'Bearer '+auth}:{}),
    },...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,...await response.json()};
  }
  const cats=()=>call('/products/categories');
  const search=(term='headphons',extra='')=>call('/products?searchMode=smart&search='+term+extra);
  assert.equal((await cats()).cacheStatus,'miss');
  assert.equal((await cats()).cacheStatus,'hit');
  const first=await search();assert.equal(first.cacheStatus,'miss');assert.equal(first.products[0].pricePaise,200000);
  assert.equal((await search()).cacheStatus,'hit');
  assert.equal((await search('earphones','&category=Audio&inStockOnly=true')).cacheStatus,'hit');
  await Product.updateOne({_id:item.id},{$set:{pricePaise:123400,stock:0}});
  const fresh=await search();assert.equal(fresh.cacheStatus,'hit');assert.equal(fresh.products[0].pricePaise,123400);assert.equal(fresh.products[0].stock,0);
  assert.equal((await search('headphons','&inStockOnly=true')).count,0);
  assert.equal((await search('headphons','&flashOnly=true')).cacheStatus,'bypass');
  const before=commands.length;
  const customer=await User.create({name:'Monitor Customer',email:'monitor-customer@example.invalid',passwordHash:'fixture',role:'customer'});
  assert.equal((await call('/admin/monitoring')).status,401);
  assert.equal((await call('/admin/monitoring','GET',undefined,customer.generateAuthToken())).status,403);
  const monitorResponse=await fetch(base+'/admin/monitoring',{headers:{authorization:'Bearer '+token}});
  assert.equal(monitorResponse.status,200);
  assert.equal(monitorResponse.headers.get('cache-control'),'private, no-store');
  const monitor=await monitorResponse.json();
  assert.equal(monitor.database.status,'reachable');
  assert.equal(monitor.redis.status,'disabled');
  assert.equal(monitor.queue.status,'disabled');
  assert.equal(monitor.metrics,null);
  assert.equal((await call('/products?includeInactive=true')).status,401);
  assert.equal((await call('/products/'+item.id)).status,200);
  assert.equal(commands.length,before);
  const create=await call('/products','POST',{name:'Travel Camera',category:'Photography',description:'Compact lens',pricePaise:300000,stock:1,imageUrl:'/test.jpg'},token);
  assert.equal(create.status,201);
  assert.deepEqual((await cats()).categories,['Audio','Photography']);
  assert.equal((await search('camera')).products[0].name,'Travel Camera');
  const patch=await call('/products/'+item.id,'PATCH',{name:'Gaming Mouse',category:'Accessories',stock:1},token);
  assert.equal(patch.status,200);
  assert.deepEqual((await cats()).categories,['Accessories','Photography']);
  assert.equal((await search('headphons')).count,0);
  assert.equal((await search('mouse')).products[0].name,'Gaming Mouse');
  await call('/products/'+item.id,'PATCH',{isActive:false},token);
  assert.equal((await search('mouse')).count,0);
  assert.equal((await call('/products/'+create.product._id,'DELETE',undefined,token)).status,200);
  assert.deepEqual((await cats()).categories,[]);
  assert.equal((await cats()).cacheStatus,'hit'); // empty results cache correctly
  const encoded=[...redis.values()].join(' ');
  for(const field of ['"pricePaise"','"stock"','"flashSale"','"passwordHash"','cache-admin'])assert.ok(!encoded.includes(field));
  offline=true;
  assert.equal((await cats()).cacheStatus,'bypass');
  const outage=await call('/products','POST',{name:'New Keyboard',category:'Accessories',description:'Mechanical',pricePaise:200000,stock:1,imageUrl:'/test.jpg'},token);
  assert.equal(outage.status,201);
  const during=await search('keyboard');assert.equal(during.cacheStatus,'bypass');assert.equal(during.products[0].name,'New Keyboard');
  assert.deepEqual((await cats()).categories,['Accessories']);
});
