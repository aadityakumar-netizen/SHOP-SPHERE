import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import User from '../src/models/User.js';
import { placeOrder } from '../src/services/orderLifecycle.service.js';
import { settlePayment } from '../src/services/paymentSettlement.service.js';
import { createMongoOrderConfirmationRepository, createOrderConfirmationService } from '../src/services/orderConfirmation.service.js';
import { createJobProcessor, createJobReceiver, createJobTransport, validJob } from '../src/services/orderJobs.service.js';
import { jobConfig, JOB_URL, JOB_PATH, RECOVERY_CRON, MAX_JOB_ATTEMPTS } from '../src/services/orderJobConfig.js';

const fakeEnv = { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', NODE_ENV: 'production',
  QSTASH_URL: 'https://qstash.upstash.io', QSTASH_TOKEN: 'fake-local-only',
  QSTASH_CURRENT_SIGNING_KEY: 'fake-signing-key-for-tests', QSTASH_NEXT_SIGNING_KEY: 'fake-next-key' };
const config = jobConfig(fakeEnv);
const address = { fullName: 'Fixture Customer', phone: '9876543210', street: 'Fixture Lane', city: 'Delhi', state: 'Delhi', postalCode: '110001' };
const fixedNow = new Date();
const deadline = new Date(fixedNow.getTime() + 3600000);
const marked = { confirmationJobCreatedAt: fixedNow, confirmationJobDeadline: deadline };
const snapshot = '+confirmationJobCreatedAt +confirmationJobDeadline +confirmationEmailStatus +confirmationEmailAttemptCount +confirmationEmailLockExpiresAt +confirmationEmailNextRetryAt';
let db, product, user, other;
before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1,
    args: process.platform === 'win32' ? [] : ['--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false'] } });
  await mongoose.connect(db.getUri('isolated_jobs_test'));
  await Promise.all([Order.init(), Product.init(), User.init()]);
  product = await Product.create({ name: 'Fixture', category: 'Audio', description: 'Fixture', imageUrl: '/fixture.jpg', pricePaise: 10000, stock: 40 });
  user = await User.create({ name: 'Alice', email: 'alice@example.test', passwordHash: randomUUID() });
  other = await User.create({ name: 'Bob', email: 'bob@example.test', passwordHash: randomUUID() });
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const makeOrder = (overrides = {}) => Order.create({ user: user._id, checkoutKey: randomUUID(),
  orderItems: [{ product: product._id, name: product.name, imageUrl: '/fixture.jpg', quantity: 1, pricePaise: 10000, lineTotalPaise: 10000 }],
  shippingAddress: address, subtotalPaise: 10000, totalAmountPaise: 10000, paymentMethod: 'cod', ...overrides });
const service = (sendEmail, now = () => new Date()) => createOrderConfirmationService({
  repository: createMongoOrderConfirmationRepository({ OrderModel: Order, UserModel: User }),
  now, sendEmail, logger: {},
}).requestOrderConfirmationEmail;
const bodyFor = order => ({ v: 1, kind: 'confirmation', orderId: String(order._id) });
const get = order => Order.findById(order._id).select(snapshot).lean();
const useProductionConfig = async task => {
  const original = Object.fromEntries(Object.keys(fakeEnv).map(key => [key, process.env[key]]));
  Object.assign(process.env, fakeEnv);
  try { return await task(); } finally {
    for (const [key, value] of Object.entries(original)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
};

test('queue config refuses preview, local, missing keys, unsafe endpoints and tests', () => {
  assert.ok(config);
  for (const env of [{ VERCEL_ENV: 'preview' }, { VERCEL: '' }, { VERCEL_GIT_COMMIT_REF: 'feat/flash-sale' },
    { QSTASH_TOKEN: '' }, { QSTASH_NEXT_SIGNING_KEY: '' }, { QSTASH_URL: 'https://evil.example' }, { NODE_ENV: 'test' }]) assert.equal(jobConfig({ ...fakeEnv, ...env }), null);
});
test('strict versioned message validation excludes PII and unexpected fields', () => {
  assert.ok(validJob({ v: 1, kind: 'probe' }));
  assert.ok(validJob({ v: 1, kind: 'recovery' }));
  assert.ok(validJob({ v: 1, kind: 'confirmation', orderId: 'a'.repeat(24) }));
  for (const body of [{ v: 1, kind: 'probe', email: 'private' }, { v: 2, kind: 'recovery' }, { v: 1, kind: 'confirmation', orderId: { $ne: null } }, null]) assert.equal(validJob(body), false);
});
test('transport uses fixed destination, minimal payload, stable deduplication and one stable recovery schedule', async () => {
  const calls = [];
  const transport = createJobTransport({ config, fetchImpl: async (url, options) => {
    calls.push({ url, options }); return new Response(JSON.stringify({ messageId: 'test' }), { status: 200 });
  } });
  await transport.publish('a'.repeat(24)); await transport.publish('a'.repeat(24)); await transport.recovery();
  assert.equal(calls[0].url, config.baseUrl + '/v2/publish/' + JOB_URL);
  assert.deepEqual(JSON.parse(calls[0].options.body), { v: 1, kind: 'confirmation', orderId: 'a'.repeat(24) });
  assert.equal(calls[0].options.headers['Upstash-Deduplication-Id'], calls[1].options.headers['Upstash-Deduplication-Id']);
  assert.equal(calls[2].url, config.baseUrl + '/v2/schedules/' + JOB_URL);
  assert.equal(calls[2].options.headers['Upstash-Cron'], RECOVERY_CRON);
});
test('outbox marker commits with COD but not unpaid Razorpay or demo; payment settlement writes once', async () => {
  await useProductionConfig(async () => {
    const buy = paymentMethod => placeOrder(user._id, randomUUID(), { items: [{ productId: String(product._id), quantity: 1 }], shippingAddress: address, paymentMethod, demoPaymentMethod: 'card' });
    const cod = (await buy('cod')).order;
    const pending = (await buy('razorpay')).order;
    const demo = (await buy('demo')).order;
    assert.ok((await get(cod)).confirmationJobCreatedAt);
    assert.equal(cod.confirmationJobCreatedAt, undefined);
    assert.equal((await get(pending)).confirmationJobCreatedAt, undefined);
    assert.equal((await get(demo)).confirmationJobCreatedAt, undefined);
    await Order.updateOne({ _id: pending._id }, { $set: { razorpayOrderId: 'order_fixture' } });
    const gateway = await Order.findById(pending._id);
    await mongoose.connection.transaction(s => settlePayment(gateway, 'pay_fixture', null, s));
    const first = await get(pending);
    assert.ok(first.confirmationJobCreatedAt);
    await mongoose.connection.transaction(s => settlePayment(gateway, 'pay_fixture', null, s));
    assert.deepEqual((await get(pending)).confirmationJobCreatedAt, first.confirmationJobCreatedAt);
  });
});
test('concurrent claims target the exact order and never send a different customer email', async () => {
  const a = await makeOrder(marked), b = await makeOrder({ ...marked, user: other._id });
  const emails = [];
  const send = service(async info => { emails.push([info.orderId, info.to]); return { accepted: true, providerMessageId: randomUUID() }; });
  const processor = createJobProcessor({ send });
  await Promise.all(Array.from({ length: 12 }, () => processor(bodyFor(b))));
  assert.deepEqual(emails, [[String(b._id), 'bob@example.test']]);
  assert.equal((await get(b)).confirmationEmailStatus, 'sent');
  assert.equal((await get(a)).confirmationEmailStatus, 'pending');
});
test('failed delivery retries after backoff and reuses provider idempotency key', async () => {
  const order = await makeOrder(marked);
  let at = fixedNow, calls = [];
  const send = service(async info => {
    calls.push(info.idempotencyKey);
    return calls.length === 1 ? { accepted: false, reason: 'provider_error' } : { accepted: true, providerMessageId: 'accepted' };
  }, () => at);
  const processor = createJobProcessor({ send, now: () => at });
  assert.equal((await processor(bodyFor(order))).status, 503);
  assert.equal((await processor(bodyFor(order))).status, 503);
  assert.equal(calls.length, 1);
  at = new Date(at.getTime()+61000);
  assert.equal((await processor(bodyFor(order))).status, 200);
  assert.deepEqual(calls, Array(2).fill('order-confirmation/' + order._id));
});
test('expired, exhausted, cancelled, unpaid, demo and unmarked orders cannot be sent', async () => {
  const targets = await Promise.all([makeOrder(), makeOrder({ ...marked, confirmationJobDeadline: new Date(0) }),
    makeOrder({ ...marked, confirmationEmailAttemptCount: MAX_JOB_ATTEMPTS }), makeOrder({ ...marked, orderStatus: 'cancelled' }),
    makeOrder({ ...marked, paymentMethod: 'razorpay' }), makeOrder({ ...marked, paymentMethod: 'demo' })]);
  let calls = 0;
  const processor = createJobProcessor({ send: async () => { calls++; return { accepted: true }; } });
  for (const order of targets) assert.equal((await processor(bodyFor(order))).status, 200);
  assert.equal(calls, 0);
  const repo = createMongoOrderConfirmationRepository({ OrderModel: Order, UserModel: User });
  for (const order of targets) assert.equal(await repo.claimEligibleOrder({ orderId: order._id, now: new Date(), lockToken: 'test', lockExpiresAt: deadline, jobOnly: true }), null);
});
test('outbox sweep recovers marker left without publish, never queues legacy/canceled/terminal orders', async () => {
  await Order.deleteMany({});
  const pending = await makeOrder(marked);
  const expiredLock = await makeOrder({ ...marked, confirmationEmailStatus: 'sending', confirmationEmailLockExpiresAt: new Date(0) });
  await makeOrder(); await makeOrder({ ...marked, confirmationEmailStatus: 'sent' });
  await makeOrder({ ...marked, confirmationEmailLastErrorCode: 'invalid_recipient' });
  await makeOrder({ ...marked, orderStatus: 'cancelled' });
  const calls = [];
  let unavailable = true;
  const processor = createJobProcessor({ transport: { publish: async (id, slot) => {
    calls.push([id, slot]); if (unavailable) throw new Error('network'); } } });
  assert.equal((await processor({ v: 1, kind: 'recovery' })).status, 503);
  unavailable = false;
  assert.equal((await processor({ v: 1, kind: 'recovery' })).status, 200);
  assert.deepEqual(new Set(calls.map(c => c[0])), new Set([String(pending._id), String(expiredLock._id)]));
  assert.equal(calls[0][1], calls[2][1]);
});
test('real QStash signature verification rejects tampered body and wrong URL, accepts rotated keys; probe accesses no database', async () => {
  const app = express();
  let connected = 0;
  app.post(JOB_PATH, express.raw({ type: 'application/json', limit: '8kb' }), createJobReceiver({
    configProvider: () => config, connect: async () => { connected++; }, processorFactory: () => createJobProcessor(),
  }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port + JOB_PATH;
    const body = JSON.stringify({ v: 1, kind: 'probe' });
    const signature = (payload, key, url = JOB_URL) => jwt.sign({ body: createHash('sha256').update(payload).digest('base64url') }, key, { issuer: 'Upstash', subject: url, expiresIn: 300 });
    const request = (data, sig) => fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', ...(sig && { 'upstash-signature': sig }) }, body: data });
    assert.equal((await request(body)).status, 401);
    assert.equal((await request(body, signature(body, 'wrong-key'))).status, 401);
    assert.equal((await request(body + ' ', signature(body, config.currentSigningKey))).status, 401);
    assert.equal((await request(body, signature(body, config.currentSigningKey, 'https://other.example'))).status, 401);
    assert.equal((await request(body, signature(body, config.currentSigningKey))).status, 200);
    assert.equal((await request(body, signature(body, config.nextSigningKey))).status, 200);
    assert.equal(connected, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
