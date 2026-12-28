import { redisConfig } from './catalogueCache.service.js';

export const HOUR_MS = 3600000;
export const HISTORY_HOURS = 24;
export const HOURLY_LIMIT = 60;
const prefix = 'shopsphere:prod:monitoring:v1:';
const groups = ['health', 'catalogue', 'authentication', 'orders', 'payments', 'recommendations', 'admin', 'background jobs', 'other'];
const hourOf = ms => Math.floor(ms / HOUR_MS);
const keyOf = hour => prefix + hour;
const methods = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'];

// No raw URLs, identifiers or caller-provided strings enter logs or Redis.
export function requestGroup(path) {
  if (typeof path !== 'string' || !/^\/api\/v1(?:\/|$)/.test(path)) return null;
  const segment = path.split('/')[3];
  if (segment === 'admin' && /^\/api\/v1\/admin\/monitoring(?:\/|$)/.test(path)) return null;
  const mapping = { health: 'health', products: 'catalogue', auth: 'authentication', orders: 'orders',
    payments: 'payments', recommendations: 'recommendations', admin: 'admin', internal: 'background jobs' };
  return Object.hasOwn(mapping, segment) ? mapping[segment] : 'other';
}

export function safeRequestEvent({ group, method, status, durationMs, at, paymentFailureReported = false }) {
  if (!groups.includes(group) || !Number.isInteger(status) || status < 100 || status > 599 ||
      !Number.isFinite(durationMs) || !Number.isSafeInteger(at) || at < 0) return null;
  return { group, method: methods.includes(method) ? method : 'OTHER', status,
    durationMs: Math.min(300000, Math.max(0, Math.round(durationMs))), at,
    paymentFailureReported: group === 'payments' && status === 200 && paymentFailureReported === true };
}

// Atomic across serverless instances. First 60 records in each UTC hour stay
// bounded even under load; a saturated hour is explicitly marked on read.
const recordScript = `
local n = redis.call('LLEN', KEYS[1])
if n >= tonumber(ARGV[2]) then return 0 end
redis.call('LPUSH', KEYS[1], ARGV[1])
redis.call('EXPIRE', KEYS[1], 90000)
return 1`;

export function summarizeHours(recordsByHour, now) {
  const windowStart = now - HISTORY_HOURS * HOUR_MS;
  const values = [];
  let cappedHours = 0;
  const trend = recordsByHour.map(({ hour, records }) => {
    if (records.length >= HOURLY_LIMIT) cappedHours++;
    const events = records.slice(0, HOURLY_LIMIT).flatMap(raw => {
      try {
        const data = JSON.parse(raw);
        const item = safeRequestEvent(data);
        return item && hourOf(item.at) === hour && item.at > windowStart && item.at <= now ? [item] : [];
      } catch { return []; }
    });
    values.push(...events);
    return { hour: hour * HOUR_MS, requests: events.length, serverErrors: events.filter(e=>e.status>=500).length,
      capped: records.length >= HOURLY_LIMIT };
  });
  const summarize = items => {
    const count = items.length;
    const sorted = items.map(item=>item.durationMs).sort((a,b)=>a-b);
    return { requests: count, serverErrors: items.filter(e=>e.status>=500).length,
      clientErrors: items.filter(e=>e.status>=400&&e.status<500).length,
      avgMs: count ? Math.round(sorted.reduce((a,b)=>a+b,0)/count) : null,
      p95Ms: count ? sorted[Math.ceil(count*.95)-1] : null };
  };
  const summary = summarize(values);
  return { ...summary, cappedHours, hourlyLimit: HOURLY_LIMIT, trend,
    paymentFailureReports: values.filter(e=>e.paymentFailureReported).length,
    routes: groups.map(group=>({ group, ...summarize(values.filter(item=>item.group===group)) })),
    incidents: values.filter(e=>e.status>=500 || e.paymentFailureReported).sort((a,b)=>b.at-a.at).slice(0,12),
    lastRecordedAt: values.length ? Math.max(...values.map(e=>e.at)) : null };
}

export function createMonitoring({ runtime = process.env, fetchImpl = (...args)=>fetch(...args), clock = Date.now } = {}) {
  const config = runtime.NODE_ENV === 'test' ? null : redisConfig(runtime);
  let saturatedHour = -1, retryAfter = 0;
  async function redis(args, pipeline = false) {
    const response = await fetchImpl(config.url + (pipeline ? '/pipeline' : ''), {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(1000),
      headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'}, body:JSON.stringify(args),
    });
    if (!response.ok) throw new Error('Monitoring store unavailable');
    return response.json();
  }
  async function record(raw) {
    const event = safeRequestEvent(raw), now = clock();
    if (!config || !event || now < retryAfter || hourOf(event.at) !== hourOf(now) || saturatedHour === hourOf(now)) return false;
    try {
      const result = await redis(['EVAL',recordScript,1,keyOf(hourOf(now)),JSON.stringify(event),HOURLY_LIMIT]);
      if (result?.error || ![0,1].includes(result?.result)) throw new Error('Invalid response');
      if (result.result === 0) saturatedHour = hourOf(now);
      return result.result === 1;
    } catch { retryAfter = now + 60000; return false; }
  }
  async function snapshot() {
    const now = clock();
    if (!config) return { status:'disabled', metrics:null };
    try {
      // Include partial first and current hour; then filter exact last 24h.
      const hours = Array.from({length:HISTORY_HOURS+1},(_,i)=>hourOf(now)-HISTORY_HOURS+i);
      const results = await redis(hours.map(hour=>['LRANGE',keyOf(hour),0,HOURLY_LIMIT-1]),true);
      if (!Array.isArray(results) || results.length!==hours.length || results.some(row=>row?.error || !Array.isArray(row?.result)
        || row.result.length > HOURLY_LIMIT || row.result.some(item=>typeof item!=='string'||item.length>512))) throw new Error('Invalid response');
      return { status:'reachable', metrics:summarizeHours(hours.map((hour,i)=>({hour,records:results[i].result})),now) };
    } catch { return { status:'unavailable', metrics:null }; }
  }
  return { record, snapshot };
}
export const monitoring = createMonitoring();
