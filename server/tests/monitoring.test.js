import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMonitoring, safeRequestEvent, requestGroup, HOUR_MS, HOURLY_LIMIT, summarizeHours } from '../src/services/monitoring.service.js';
import { createRequestMonitoring } from '../src/middleware/requestMonitoring.js';
import { createMonitoringController } from '../src/controllers/monitoring.controller.js';

const runtime={VERCEL:'1',VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',KV_REST_API_URL:'https://redis-fixture.invalid',KV_REST_API_TOKEN:'fixture'};
const now=1700000000000;
const event=(overrides={})=>({group:'catalogue',method:'GET',status:200,durationMs:25,at:now,...overrides});
const hour=Math.floor(now/HOUR_MS);
function fakeRedis(){
  const lists=new Map(),calls=[];
  let offline=false;
  return {lists,calls,down(){offline=true},up(){offline=false},fetch:async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});
    assert.equal(opts.headers.Authorization,'Bearer fixture');
    assert.equal(opts.redirect,'error');
    if(offline)throw Error('secret provider failure');
    const command=JSON.parse(opts.body);
    let reply;
    if(url.endsWith('/pipeline')){
      assert.equal(command.length,25);
      reply=command.map(([op,key,start,end])=>{
        assert.equal(op,'LRANGE');assert.equal(start,0);assert.equal(end,59);
        return {result:(lists.get(key)||[]).slice(start,end+1)};
      });
    } else {
      const [op,lua,keys,key,raw,limit]=command;
      assert.equal(op,'EVAL');assert.equal(keys,1);assert.equal(limit,HOURLY_LIMIT);
      assert.match(lua,/EXPIRE.*90000/);
      assert.match(key,/^shopsphere:prod:monitoring:v1:\d+$/);
      const list=lists.get(key)||[];
      if(list.length>=limit)reply={result:0};
      else {list.unshift(raw);lists.set(key,list);reply={result:1};}
    }
    return {ok:true,json:async()=>reply};
  }};
}
test('fixed route groups and strict event field allowlist never retain caller data',()=>{
  assert.equal(requestGroup('/api/v1/products/secret-id'),'catalogue');
  assert.equal(requestGroup('/api/v1/internal/jobs/order-confirmation'),'background jobs');
  assert.equal(requestGroup('/api/v1/admin/monitoring'),null);
  assert.equal(requestGroup('/api/v1/admin/monitoring/'),null);
  assert.equal(requestGroup('/api/v1/__proto__/secret'),'other');
  assert.equal(requestGroup('/foo'),null);
  const e=safeRequestEvent(event({method:'evil',status:200,durationMs:999999,email:'secret',rawPath:'/secret',paymentFailureReported:true}));
  assert.deepEqual(e,event({method:'OTHER',durationMs:300000,paymentFailureReported:false}));
  assert.equal(safeRequestEvent(event({group:'customer@example.invalid'})),null);
  assert.equal(safeRequestEvent(event({durationMs:Infinity})),null);
  assert.equal(safeRequestEvent(event({status:999})),null);
  assert.equal(safeRequestEvent(event({group:'payments',status:403,paymentFailureReported:true})).paymentFailureReported,false);
});
test('production-only telemetry stays disabled in test, preview, local and non-main deployments',async()=>{
  for(const overrides of [{NODE_ENV:'test'},{VERCEL_ENV:'preview'},{VERCEL:'0'},{VERCEL_GIT_COMMIT_REF:'feat/other'},{KV_REST_API_TOKEN:''}]){
    const redis=fakeRedis();
    const store=createMonitoring({runtime:{...runtime,...overrides},fetchImpl:redis.fetch,clock:()=>now});
    assert.equal(await store.record(event()),false);
    assert.deepEqual(await store.snapshot(),{status:'disabled',metrics:null});
    assert.equal(redis.calls.length,0);
  }
});
test('atomic hourly cap shared across instances, snapshots and next-hour rollover',async()=>{
  const redis=fakeRedis();let time=now;
  const stores=[0,1].map(()=>createMonitoring({runtime,fetchImpl:redis.fetch,clock:()=>time}));
  const results=await Promise.all(Array.from({length:80},(_,i)=>stores[i%2].record(event({durationMs:i,status:i===0?503:200,secret:'never-retain'}))));
  assert.equal(results.filter(Boolean).length,60);
  const {status,metrics:m}=await stores[0].snapshot();
  assert.equal(status,'reachable');assert.equal(m.requests,60);assert.equal(m.cappedHours,1);
  assert.equal(m.serverErrors,1);assert.equal(m.p95Ms,56);assert.equal(m.avgMs,30);
  assert.equal(m.trend.length,25);assert.equal(m.routes.find(x=>x.group==='catalogue').requests,60);
  assert.equal(m.incidents.length,1);
  assert.ok(!JSON.stringify([...redis.lists.values()]).includes('never-retain'));
  const n=redis.calls.length;assert.equal(await stores[0].record(event()),false);assert.equal(redis.calls.length,n);
  time=(hour+1)*HOUR_MS;
  assert.equal(await stores[0].record(event({at:now})),false);
  assert.equal(await stores[0].record(event({at:time,group:'payments',paymentFailureReported:true})),true);
  assert.equal((await stores[0].snapshot()).metrics.paymentFailureReports,1);
});
test('sliding 24-hour window excludes future, expired and malformed entries',()=>{
  const first=now-24*HOUR_MS;
  const rows=[{hour:hour-24,records:[event({at:first}),event({at:first+1})].map(JSON.stringify)},
    {hour,records:[JSON.stringify(event({at:now+1})),JSON.stringify(event({status:400})),JSON.stringify(event({group:'payments',paymentFailureReported:true})), 'bad']}];
  const m=summarizeHours(rows,now);
  assert.equal(m.requests,3);assert.equal(m.clientErrors,1);assert.equal(m.paymentFailureReports,1);assert.equal(m.lastRecordedAt,now);
  assert.equal(summarizeHours([],now).p95Ms,null);
});
test('Redis failure backs off writes and never pretends an unavailable snapshot is empty',async()=>{
  let time=now;const redis=fakeRedis();const store=createMonitoring({runtime,fetchImpl:redis.fetch,clock:()=>time});
  redis.down();assert.equal(await store.record(event()),false);
  assert.equal(await store.record(event()),false);assert.equal(redis.calls.length,1);
  assert.deepEqual(await store.snapshot(),{status:'unavailable',metrics:null});
  redis.up();time+=60001;assert.equal(await store.record(event({at:time})),true);
  assert.equal((await store.snapshot()).metrics.requests,1);
  const broken=createMonitoring({runtime,clock:()=>time,fetchImpl:async()=>({ok:true,json:async()=>[{result:[]}]})});
  assert.deepEqual(await broken.snapshot(),{status:'unavailable',metrics:null});
});
test('middleware records completed requests and authorized payment flag only, without blocking response',async()=>{
  const records=[],logs=[];let pending,mono=100,next=0;
  const log={log:x=>logs.push(x),error:x=>logs.push(x),warn:x=>logs.push(x)};
  const middleware=createRequestMonitoring({runtime,store:{record:async v=>records.push(v)},defer:p=>{pending=p},clock:()=>now,monotonic:()=>mono,log});
  const res=Object.assign(new EventEmitter(),{statusCode:200,locals:{paymentFailureReported:true},writableFinished:true});
  middleware({path:'/api/v1/payments/log-failure',method:'POST',body:{email:'private@example.invalid'},headers:{Authorization:'secret'}},res,()=>next++);
  assert.equal(next,1);assert.equal(records.length,0);mono=155;res.emit('finish');res.emit('finish');await pending;
  assert.deepEqual(records,[event({group:'payments',method:'POST',durationMs:55,paymentFailureReported:true})]);
  assert.equal(logs.length,1);assert.ok(!logs[0].includes('private')&&!logs[0].includes('secret'));
  const closed=Object.assign(new EventEmitter(),{statusCode:200,writableFinished:false});
  middleware({path:'/api/v1/products',method:'GET'},closed,()=>next++);closed.emit('close');await pending;
  assert.equal(records.length,1);
  middleware({path:'/api/v1/admin/monitoring',method:'GET'},new EventEmitter(),()=>next++);
  assert.equal(next,3);
});
test('controller checks dependencies read-only, reports disabled/unavailable accurately',async()=>{
  let payload,headers={},pings=0;
  const res={set:(k,v)=>headers[k]=v,json:v=>payload=v};
  const handler=createMonitoringController({store:{snapshot:async()=>({status:'reachable',metrics:{requests:0}})},db:{readyState:1,db:{command:async cmd=>{assert.deepEqual(cmd,{ping:1});pings++}}},queueConfig:()=>({token:'private'}),queueTransport:()=>({scheduleStatus:async()=> 'scheduled'}),clock:()=>now});
  await handler({},res);assert.equal(pings,1);assert.equal(headers['Cache-Control'],'private, no-store');
  assert.equal(payload.database.status,'reachable');assert.equal(payload.queue.status,'reachable');
  assert.equal(payload.redis.status,'reachable');assert.ok(!JSON.stringify(payload).includes('private'));
  await createMonitoringController({db:{readyState:0},store:{snapshot:async()=>{throw Error('secret')}},queueConfig:()=>null,clock:()=>now})({},res);
  assert.equal(payload.database.status,'unavailable');assert.equal(payload.queue.status,'disabled');assert.equal(payload.redis.status,'unavailable');assert.equal(payload.metrics,null);
});
