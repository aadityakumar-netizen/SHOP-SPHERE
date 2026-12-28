import { waitUntil } from '@vercel/functions';
import { performance } from 'node:perf_hooks';
import { requestGroup, safeRequestEvent, monitoring } from '../services/monitoring.service.js';

// Register before the response finishes. Vercel keeps the invocation alive
// for bounded best-effort telemetry, without extending response latency.
export function createRequestMonitoring({
  store = monitoring, defer = waitUntil, runtime = process.env,
  clock = Date.now, monotonic = () => performance.now(), log = console,
} = {}) {
  return (req, res, next) => {
    const group = requestGroup(req.path);
    if (!group || runtime.NODE_ENV === 'test' || req.method === 'OPTIONS') return next();
    const start = monotonic();
    const pending = new Promise(resolve => {
      res.once('finish', () => {
        const event = safeRequestEvent({ group, method:req.method, status:res.statusCode,
          durationMs:monotonic()-start, at:clock(), paymentFailureReported:res.locals?.paymentFailureReported });
        if (!event) return resolve();
        // Fixed schema: no IP address, headers, request body, raw URL, or error object.
        try {
          const level = event.status>=500 ? 'error' : event.paymentFailureReported ? 'warn' : 'log';
          log[level](JSON.stringify({ event:'http.completed', ...event }));
        } catch { /* logger failures must not affect requests */ }
        Promise.resolve().then(()=>store.record(event)).catch(()=>{}).finally(resolve);
      });
      res.once('close', () => { if (!res.writableFinished) resolve(); });
    });
    if (runtime.VERCEL === '1') {
      try { defer(pending); } catch { /* telemetry stays best effort outside Vercel */ }
    }
    next();
  };
}
export default createRequestMonitoring();
