import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatalogueCache, redisConfig, searchMetadata } from '../src/services/catalogueCache.service.js';

const runtime = { VERCEL:'1', VERCEL_ENV:'production', VERCEL_GIT_COMMIT_REF:'main',
  KV_REST_API_URL:'https://cache-fixture.invalid', KV_REST_API_TOKEN:'fixture-token' };

function fixture() {
  const store = new Map(), commands = [];
  let now = 0, down = false;
  const response = result => ({ ok:true, json:async()=>({result}) });
  const fetchImpl = async (url, options) => {
    assert.equal(url, runtime.KV_REST_API_URL);
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    assert.equal(options.redirect, 'error');
    const [op, key, value, ex, seconds] = JSON.parse(options.body);
    commands.push([op, key, value, ex, seconds]);
    if (down) throw new Error('fixture outage');
    if (op === 'MGET') return response([key,value].map(k => {
      const entry=store.get(k);
      return entry && entry.expires > now ? entry.value : null;
    }));
    if (op === 'SET') {
      store.set(key,{value,expires:ex==='EX' ? now+seconds*1000 : Infinity});
      return response('OK');
    }
    throw new Error('Unexpected command');
  };
  return { store, commands, clock:()=>now, advance:ms=>{now+=ms;}, down:value=>{down=value;},
    cache:()=>createCatalogueCache({runtime,fetchImpl,clock:()=>now}) };
}

test('only production main can use credentials; rejects insecure/missing URL or token',()=>{
  assert.ok(redisConfig(runtime));
  for (const changed of [{VERCEL_ENV:'preview'},{VERCEL_ENV:'development'},{VERCEL:'0'},
    {VERCEL_GIT_COMMIT_REF:'feat/ui-ux-redesign'},{KV_REST_API_URL:'http://example.com'},
    {KV_REST_API_URL:'https://user:pass@example.com'},{KV_REST_API_TOKEN:''}]) {
    assert.equal(redisConfig({...runtime,...changed}),null);
  }
  assert.ok(redisConfig({...runtime,KV_REST_API_URL:'',KV_REST_API_TOKEN:'',
    UPSTASH_REDIS_REST_URL:'https://cache-fixture.invalid',UPSTASH_REDIS_REST_TOKEN:'other'}));
});

test('shared cache across instances, expiry and fixed keyspace',async()=>{
  const f=fixture(), one=f.cache(), two=f.cache();
  let reads=0; const load=async()=>['Audio '+(++reads)];
  assert.deepEqual(await one.read('categories',load),{value:['Audio 1'],status:'miss'});
  assert.deepEqual(await two.read('categories',load),{value:['Audio 1'],status:'hit'});
  assert.equal(reads,1);
  f.advance(60_000);
  assert.deepEqual(await two.read('categories',load),{value:['Audio 2'],status:'miss'});
  assert.equal(f.commands.filter(x=>x[0]==='SET')[0][4],60);
  await assert.rejects(one.read('private-query',load));
});

test('invalidate protects against stale concurrent fills across instances',async()=>{
  const f=fixture(), a=f.cache(), b=f.cache();
  let finish, started;
  const loading=new Promise(r=>{started=r});
  const slow=a.read('categories',()=>{started();return new Promise(r=>{finish=r})});
  await loading;
  assert.equal(await b.invalidate(),true);
  assert.equal((await b.read('categories',async()=>['New'])).status,'miss');
  finish(['Old']); await slow;
  assert.deepEqual((await b.read('categories',async()=>['New'])).value,['New']);
});

test('coalesces same-generation misses and does not reuse old generation promises',async()=>{
  const f=fixture(), a=f.cache();
  let finish, started, reads=0;
  const loading=new Promise(r=>{started=r});
  const load=()=>{reads++;started();return new Promise(r=>{finish=r})};
  const first=a.read('categories',load);await loading;
  const second=a.read('categories',load);await new Promise(r=>setImmediate(r));
  assert.equal(reads,1);
  await a.invalidate();
  assert.deepEqual((await a.read('categories',async()=>['New'])).value,['New']);
  finish(['Old']);await Promise.all([first,second]);
  assert.deepEqual((await a.read('categories',async()=>['New'])).value,['New']);
});

test('cache failure bypasses, limits retry storms and attempts write invalidation',async()=>{
  const f=fixture(), a=f.cache();f.down(true);
  assert.deepEqual(await a.read('categories',async()=>['DB']),{value:['DB'],status:'bypass'});
  const calls=f.commands.length;
  assert.equal((await a.read('categories',async()=>['DB'])).status,'bypass');
  assert.equal(f.commands.length,calls);
  assert.equal(await a.invalidate(),false);
  assert.equal(f.commands.length,calls+1);
  f.advance(15_001);f.down(false);
  assert.equal((await a.read('categories',async()=>['DB'])).status,'miss');
});

test('timeouts fail open without leaking transport errors; DB failures still propagate',async()=>{
  const a=createCatalogueCache({runtime,timeoutMs:10,fetchImpl:(_,options)=>new Promise((resolve,reject)=>{
    options.signal.addEventListener('abort',()=>reject(new Error('private credential')));
  })});
  assert.equal((await a.read('categories',async()=>['DB'])).status,'bypass');
  await assert.rejects(a.read('categories',async()=>{throw new Error('database failed')}),/database failed/);
});

test('preview never performs any cache requests even with production credentials',async()=>{
  let calls=0;
  const a=createCatalogueCache({runtime:{...runtime,VERCEL_ENV:'preview'},fetchImpl:async()=>{calls++;throw Error()}});
  assert.equal((await a.read('categories',async()=>['Preview'])).status,'bypass');
  assert.equal(await a.invalidate(),false);
  assert.equal(calls,0);
});

test('malformed cache records are rebuilt; oversize or incomplete values not stored',async()=>{
  const f=fixture(), a=f.cache();
  await a.read('categories',async()=>['Audio']);
  const key=[...f.store.keys()][0];
  f.store.set(key,{value:'{broken',expires:Infinity});
  assert.deepEqual(await a.read('categories',async()=>['Updated']),{value:['Updated'],status:'miss'});
  await a.invalidate();
  const count=f.commands.filter(x=>x[0]==='SET').length;
  assert.equal((await a.read('categories',async()=>['x'.repeat(600_000)])).status,'bypass');
  assert.equal((await a.read('search',async()=>[{_id:'bad'}])).status,'bypass');
  assert.equal(f.commands.filter(x=>x[0]==='SET').length,count);
});

test('metadata only; search snapshots expire at 45 seconds',async()=>{
  const f=fixture(), a=f.cache();
  const metadata=searchMetadata([{_id:'0123456789abcdef01234567',name:'Earbuds',category:'Audio',
    description:'Wireless',stock:1,pricePaise:100,flashSale:{},user:'not-public',tags:['sound']}]);
  assert.deepEqual(Object.keys(metadata[0]).sort(),['_id','brand','category','description','name','tags']);
  assert.equal((await a.read('search',async()=>metadata)).status,'miss');
  f.advance(44_999);assert.equal((await a.read('search',async()=>metadata)).status,'hit');
  f.advance(1);assert.equal((await a.read('search',async()=>metadata)).status,'miss');
});

test('write failure returns the already-loaded fresh data without a redundant database read',async()=>{
  let reads=0;const a=createCatalogueCache({runtime,fetchImpl:async(_,o)=>{
    const [op]=JSON.parse(o.body);
    if(op==='MGET')return {ok:true,json:async()=>({result:[null,null]})};
    return {ok:false};
  }});
  assert.deepEqual(await a.read('categories',async()=>{reads++;return ['Audio']}),{value:['Audio'],status:'bypass'});
  assert.equal(reads,1);
});
