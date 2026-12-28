import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMonitoring,errorRate,groupLabel,monitorTime } from '../src/utils/monitoringPresentation.js';
const now=1700000000000;
const totals={requests:0,serverErrors:0,clientErrors:0,p95Ms:null,avgMs:null};
const empty={...totals,paymentFailureReports:0,hourlyLimit:60,cappedHours:0,lastRecordedAt:null,
  trend:Array.from({length:25},(_,i)=>({hour:now-(24-i)*3600000,requests:0,serverErrors:0,capped:false})),
  routes:['health','catalogue','authentication','orders','payments','recommendations','admin','background jobs','other'].map(group=>({group,...totals})),incidents:[]};
const payload=(metrics=empty,status='reachable')=>({success:true,generatedAt:now,database:{status:'reachable',latencyMs:12},redis:{status},queue:{status:'disabled'},metrics});
test('monitoring presentation handles empty, disabled, unavailable and recorded results without fake numbers',()=>{
  assert.deepEqual(parseMonitoring(payload()),payload());
  assert.equal(errorRate(empty),'—');
  for(const status of ['disabled','unavailable'])assert.equal(parseMonitoring(payload(null,status)).metrics,null);
  const populated={...empty,requests:4,serverErrors:1,clientErrors:1,p95Ms:45,avgMs:30,paymentFailureReports:1,lastRecordedAt:now};
  assert.equal(errorRate(parseMonitoring(payload(populated)).metrics),'25.0%');
  assert.equal(groupLabel('background jobs'),'Background jobs');assert.equal(groupLabel('__proto__'),'Other');
  assert.ok(monitorTime(now,true).length>0);
});
test('invalid monitoring payloads fail closed instead of displaying malformed amounts',()=>{
  for(const data of [{},{...payload(),database:{status:'unknown'}},payload(null),payload({...empty,requests:-1}),payload({...empty,trend:[]}),
    payload({...empty,incidents:[{group:'secret'}]}),payload({...empty,p95Ms:9000}),payload({...empty,hourlyLimit:600})])
    assert.throws(()=>parseMonitoring(data),/Invalid/);
});
