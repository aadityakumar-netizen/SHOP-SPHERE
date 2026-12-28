import { Receiver } from '@upstash/qstash';
import Order from '../models/Order.js';
import { requestOrderConfirmationEmail } from './orderConfirmation.service.js';
import { jobConfig, JOB_URL, RECOVERY_ID, RECOVERY_CRON, MAX_JOB_ATTEMPTS } from './orderJobConfig.js';

const idPattern = /^[a-f0-9]{24}$/;
import { TERMINAL_JOB_ERRORS as terminalErrors } from './orderJobConfig.js';
const projection = '+confirmationJobCreatedAt +confirmationJobDeadline +confirmationEmailStatus +confirmationEmailAttemptCount +confirmationEmailLastErrorCode +confirmationEmailNextRetryAt +confirmationEmailLockExpiresAt';
const marked = { confirmationJobCreatedAt: { $exists: true } };
const eligible = { $or: [{ paymentMethod: 'cod', orderStatus: { $ne: 'cancelled' } }, { paymentMethod: 'razorpay', paymentStatus: 'paid' }] };
const available = now => ({
  ...marked, confirmationJobDeadline: { $gt: now },
  confirmationEmailAttemptCount: { $lt: MAX_JOB_ATTEMPTS },
  confirmationEmailStatus: { $in: ['pending', 'sending', 'failed'] },
  confirmationEmailLastErrorCode: { $nin: terminalErrors },
  $and: [eligible, {
    $or: [{ confirmationEmailStatus: { $in: ['pending', 'failed'] },
      $or: [{ confirmationEmailNextRetryAt: null }, { confirmationEmailNextRetryAt: { $lte: now } }] },
    { confirmationEmailStatus: 'sending', confirmationEmailLockExpiresAt: { $lte: now } }],
  }],
});

export function validJob(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.v !== 1) return false;
  const keys = Object.keys(body).sort().join(',');
  return (body.kind === 'confirmation' && keys === 'kind,orderId,v' && typeof body.orderId === 'string' && idPattern.test(body.orderId)) ||
    (['recovery', 'probe'].includes(body.kind) && keys === 'kind,v');
}

// The provider keeps accepted idempotency keys for 24 hours. Automatic sends
// stop inside a 12-hour window; do not reset the order's original deadline.
function terminal(order, now) {
  return !order?.confirmationJobCreatedAt || !order.confirmationJobDeadline ||
    order.confirmationJobDeadline <= now ||
    order.confirmationEmailAttemptCount >= MAX_JOB_ATTEMPTS ||
    order.confirmationEmailStatus === 'sent' ||
    terminalErrors.includes(order.confirmationEmailLastErrorCode) ||
    (order.paymentMethod === 'cod' ? order.orderStatus === 'cancelled' :
      order.paymentMethod !== 'razorpay' || order.paymentStatus !== 'paid');
}

export function createJobTransport({ config, fetchImpl = fetch } = {}) {
  const request = async (path, { method = 'POST', body, headers = {} } = {}) => {
    const response = await fetchImpl(config.baseUrl + path, {
      method, headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json', ...headers },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(2500), redirect: 'error',
    });
    if (!response.ok) {
      // Never expose provider error bodies, credentials or destination payloads.
      throw Object.assign(new Error('Queue request failed.'), { status: response.status });
    }
    return response.json();
  };
  return {
    publish(orderId, slot = 'initial') {
      return request('/v2/publish/' + JOB_URL, {
        body: { v: 1, kind: 'confirmation', orderId },
        headers: { 'Upstash-Deduplication-Id': 'ss-confirm-' + orderId + '-' + slot,
          'Upstash-Retries': '3', 'Upstash-Timeout': '30s' },
      });
    },
    recovery() {
      return request('/v2/schedules/' + JOB_URL, {
        body: { v: 1, kind: 'recovery' },
        headers: { 'Upstash-Schedule-Id': RECOVERY_ID, 'Upstash-Cron': RECOVERY_CRON,
          'Upstash-Retries': '1', 'Upstash-Timeout': '30s' },
      });
    },
    async scheduleStatus() {
      try {
        const schedule = await request('/v2/schedules/' + RECOVERY_ID, { method: 'GET' });
        return schedule?.destination === JOB_URL && schedule?.cron === RECOVERY_CRON && schedule?.isPaused === false ? 'scheduled' : 'needs_setup';
      } catch (error) { return error.status === 404 ? 'needs_setup' : 'unavailable'; }
    },
  };
}

let schedulePromise;
let scheduleReadyUntil = 0;
async function ensureRecovery(transport, force = false) {
  if (!force && scheduleReadyUntil > Date.now()) return;
  if (!schedulePromise) {
    schedulePromise = (async () => {
      if (force || await transport.scheduleStatus() !== 'scheduled') await transport.recovery();
      scheduleReadyUntil = Date.now() + 60 * 60 * 1000;
    })().finally(() => { schedulePromise = undefined; });
  }
  await schedulePromise;
}

// Dispatch only new orders carrying the transaction-written marker. Missing
// queue credentials preserve the previous synchronous local/preview behavior.
export async function submitOrderConfirmation({ orderId, source }) {
  const config = jobConfig();
  if (!config) return requestOrderConfirmationEmail({ orderId, source });
  const order = await Order.findById(orderId).select(projection).lean();
  if (!order?.confirmationJobCreatedAt) {
    // No automatic backfill of old orders; explicit manual retry still works.
    if (source === 'customer_retry') return requestOrderConfirmationEmail({ orderId, source });
    return { accepted: false, reason: 'legacy_order' };
  }
  if (terminal(order, new Date())) return { accepted: false, reason: 'job_terminal' };
  const transport = createJobTransport({ config });
  const slot = source === 'customer_retry' ? String(Math.floor(Date.now() / 900000)) : 'initial';
  const [publish, recovery] = await Promise.allSettled([
    transport.publish(String(orderId), slot), ensureRecovery(transport),
  ]);
  if (recovery.status === 'rejected') console.warn('[ORDER JOBS] Recovery scheduling unavailable; outbox retained.');
  if (publish.status === 'rejected') console.warn('[ORDER JOBS] Queue publish unavailable; outbox retained.');
  return { accepted: false, queued: publish.status === 'fulfilled', pending: true };
}

export function createJobProcessor({ OrderModel = Order, send = requestOrderConfirmationEmail,
  now = () => new Date(), transport } = {}) {
  return async body => {
    if (!validJob(body)) return { status: 400 };
    // A signed synthetic probe touches neither MongoDB nor email.
    if (body.kind === 'probe') return { status: 200 };
    if (body.kind === 'recovery') {
      const at = now();
      const orders = await OrderModel.find(available(at)).select('_id').sort({ confirmationJobDeadline: 1 }).limit(10).lean();
      // Stable 15-minute buckets deduplicate concurrent recovery invocations.
      const results = await Promise.allSettled(orders.map(order =>
        transport.publish(String(order._id), String(Math.floor(at.getTime() / 900000)))));
      return { status: results.some(result => result.status === 'rejected') ? 503 : 200,
        recovered: results.filter(result => result.status === 'fulfilled').length };
    }
    const order = await OrderModel.findById(body.orderId).select(projection).lean();
    if (terminal(order, now())) return { status: 200 };
    const result = await send({ orderId: body.orderId, source: 'background_job', jobOnly: true });
    if (result.accepted && result.reason !== 'accepted_state_reconciliation_needed') return { status: 200 };
    const current = await OrderModel.findById(body.orderId).select(projection).lean();
    return { status: terminal(current, now()) ? 200 : 503 };
  };
}

export function createJobReceiver({ configProvider = jobConfig, connect, processorFactory = config =>
  createJobProcessor({ transport: createJobTransport({ config }) }), receiverFactory = config =>
  new Receiver({ currentSigningKey: config.currentSigningKey, nextSigningKey: config.nextSigningKey, devMode: false }) } = {}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const config = configProvider();
    if (!config) return res.status(404).end();
    const signature = req.get('Upstash-Signature');
    if (!signature || typeof signature !== 'string' || signature.length > 8192 ||
        !Buffer.isBuffer(req.body) || req.body.length > 8192 || req.originalUrl.includes('?')) return res.status(401).end();
    let valid = false;
    try {
      valid = await receiverFactory(config).verify({ signature, body: req.body.toString('utf8'), url: JOB_URL });
    } catch { /* never log signature or body */ }
    if (!valid) return res.status(401).end();
    let body;
    try { body = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).end(); }
    if (!validJob(body)) return res.status(400).end();
    try {
      if (body.kind !== 'probe') await connect();
      const result = await processorFactory(config)(body);
      return res.status(result.status).json({ success: result.status === 200 });
    } catch {
      console.warn('[ORDER JOBS] Delivery failed; provider may retry.');
      return res.status(503).json({ success: false });
    }
  };
}

export async function getJobStatus() {
  const config = jobConfig();
  if (!config) return { configured: false, recovery: 'disabled' };
  const now = new Date();
  // Count only orders created/settled while the queue was enabled.
  const [total, accepted, active, recovery] = await Promise.all([
    Order.countDocuments(marked),
    Order.countDocuments({ ...marked, confirmationEmailStatus: 'sent' }),
    Order.countDocuments({ ...marked, ...eligible, confirmationJobDeadline: { $gt: now },
      confirmationEmailAttemptCount: { $lt: MAX_JOB_ATTEMPTS }, confirmationEmailStatus: { $in: ['pending', 'sending', 'failed'] },
      confirmationEmailLastErrorCode: { $nin: terminalErrors } }),
    createJobTransport({ config }).scheduleStatus(),
  ]);
  return { configured: true, recovery, total, accepted, active, closed: Math.max(0, total - accepted - active) };
}

export async function setupJobRecovery() {
  const config = jobConfig();
  if (!config) return false;
  await ensureRecovery(createJobTransport({ config }), true);
  return true;
}
