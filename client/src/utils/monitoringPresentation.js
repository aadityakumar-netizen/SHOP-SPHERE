const groups = ['health','catalogue','authentication','orders','payments','recommendations','admin','background jobs','other'];
const labels = { 'health':'Health', catalogue:'Catalogue', authentication:'Authentication', orders:'Orders', payments:'Payments',
  recommendations:'Recommendations', admin:'Administration', 'background jobs':'Background jobs', other:'Other' };
const statuses = ['reachable','unavailable','disabled','needs_setup'];
const validCount = value => Number.isSafeInteger(value) && value>=0;
const validLatency = value => value===null || (validCount(value)&&value<=300000);
const validTime = value => Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
const validTotals = v=>v && validCount(v.requests)&&validCount(v.serverErrors)&&validCount(v.clientErrors) &&
  v.serverErrors+v.clientErrors<=v.requests && validLatency(v.avgMs)&&validLatency(v.p95Ms) &&
  (v.requests===0?(v.avgMs===null&&v.p95Ms===null):(v.avgMs!==null&&v.p95Ms!==null));
export function parseMonitoring(data) {
  if(data?.success!==true||!validTime(data.generatedAt)||![data.database,data.redis,data.queue].every(v=>statuses.includes(v?.status))
      || !validLatency(data.database.latencyMs))throw new Error('Invalid system status');
  if(data.redis.status!=='reachable')return {...data,metrics:null};
  const m=data.metrics;
  if(!validTotals(m)||!validCount(m.paymentFailureReports)||m.paymentFailureReports>m.requests||
      m.hourlyLimit!==60||!validCount(m.cappedHours)||m.cappedHours>25||
      !(m.lastRecordedAt===null||validTime(m.lastRecordedAt))||
      !Array.isArray(m.trend)||m.trend.length!==25||m.trend.some(v=>!validTime(v.hour)||!validCount(v.requests)||v.requests>60||
        !validCount(v.serverErrors)||v.serverErrors>v.requests||typeof v.capped!=='boolean')||
      !Array.isArray(m.routes)||m.routes.length!==groups.length||m.routes.some((v,i)=>v.group!==groups[i]||!validTotals(v))||
      !Array.isArray(m.incidents)||m.incidents.length>12||m.incidents.some(v=>!groups.includes(v.group)||!validTime(v.at)||
        !validLatency(v.durationMs)||v.durationMs===null||!Number.isInteger(v.status)||v.status<100||v.status>599||
        typeof v.paymentFailureReported!=='boolean'||!(v.status>=500||v.paymentFailureReported)))throw new Error('Invalid monitoring metrics');
  return data;
}
export function groupLabel(group){return Object.hasOwn(labels,group)?labels[group]:'Other';}
export function errorRate(metrics) {return metrics?.requests ? (100*metrics.serverErrors/metrics.requests).toFixed(1)+'%' : '—';}
export function monitorTime(ms,full=false) {
  return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',...(full?{day:'numeric',month:'short'}:{})}).format(ms);
}
