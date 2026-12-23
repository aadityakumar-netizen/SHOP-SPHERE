import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import Order from '../src/models/Order.js';
import Product from '../src/models/Product.js';
import WebhookEvent from '../src/models/WebhookEvent.js';

// Keep the replica set, API and credentials entirely local even with a real .env.
let database, server, base, alice, bob, admin;
const address = {
  fullName: 'Test Shopper', phone: '9876543210', street: '12 Test Lane',
  city: 'Delhi', state: 'Delhi', postalCode: '110001',
};

before(async () => {
  database = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      args: process.platform === 'win32' ? [] : [
        '--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false',
      ],
    },
  });
  Object.assign(process.env, {
    NODE_ENV: 'test', MONGODB_URI: database.getUri('checkout_test'),
    JWT_SECRET: randomUUID(), RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: randomUUID(),
    RAZORPAY_WEBHOOK_SECRET: randomUUID(), RESEND_API_KEY: '', EMAIL_FROM: '',
    ENFORCE_SHIPPING_FEE: 'false',
  });
  const { default: app } = await import('../src/app.js');
  const { default: User } = await import('../src/models/User.js');
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Product.init(), User.init(), Order.init(), WebhookEvent.init()]);
  const shopper = async (name, role) => {
    const user = await User.create({
      name, email: name + '@example.com', passwordHash: randomUUID(), role,
    });
    return user.generateAuthToken();
  };
  alice = await shopper('alice');
  bob = await shopper('bob');
  admin = await shopper('admin', 'admin');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  await database?.stop();
});

async function request(path, body, token, extra = {}, method = 'POST') {
  const response = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: 'Bearer ' + token }),
      ...extra,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...await response.json() };
}

async function product(stock = 1) {
  const item = await Product.create({
    name: randomUUID(), category: 'Audio', description: 'Test item',
    imageUrl: '/test.jpg', pricePaise: 149900, stock,
  });
  return String(item._id);
}
const line = (productId, quantity = 1) => ({ productId, quantity });
const buy = (id, key = randomUUID(), token = alice, changes = {}) => request(
  '/orders', { items: [line(id)], shippingAddress: address, ...changes }, token,
  { 'Idempotency-Key': key }
);
const stock = async id => (await Product.findById(id)).stock;
const orderCount = id => Order.countDocuments({ 'orderItems.product': id });
const cancel = id => request('/orders/' + id + '/cancel', {}, alice, {}, 'PATCH');
const advance = (id, status) => request('/admin/orders/' + id + '/status', { status }, admin, {}, 'PATCH');

test('two different customers compete for the last unit', async () => {
  const id = await product();
  const results = await Promise.all([buy(id), buy(id, randomUUID(), bob)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal(await orderCount(id), 1);
  assert.equal(await stock(id), 0);
});

test('100 independent checkout attempts for 10 units reserve exactly 10', async () => {
  const id = await product(10);
  const results = await Promise.all(Array.from({ length: 100 }, () => buy(id)));
  assert.equal(results.filter(r => r.status === 201).length, 10);
  assert.equal(results.filter(r => r.status === 409).length, 90);
  assert.equal(await orderCount(id), 10);
  assert.equal(await stock(id), 0);
});

test('a retried checkout returns the original order even when stock is exhausted', async () => {
  const id = await product(2);
  const key = randomUUID();
  const requests = Array.from({ length: 12 }, () => buy(id, key, alice, {
    items: [line(id), line(id)], paymentMethod: 'cod',
  }));
  const results = await Promise.all(requests);
  assert.equal(results.filter(r => r.status === 201).length, 1);
  assert.equal(results.filter(r => r.status === 200 && r.replayed).length, 11);
  assert.equal(new Set(results.map(r => r.order._id)).size, 1);
  assert.equal(results[0].order.orderItems.length, 1);
  assert.equal(results[0].order.totalAmountPaise, 299800);
  assert.equal(results[0].order.checkoutKey, undefined);
  assert.equal(await stock(id), 0);
  assert.equal(await orderCount(id), 1);
  const repeat = await buy(id, key, alice, { items: [line(id, 2)], paymentMethod: 'cod' });
  assert.equal(repeat.order._id, results[0].order._id);
  assert.equal((await buy(id, key)).status, 409);
  assert.equal((await buy(id, key, alice, {
    items: [line(id, 2)], paymentMethod: 'cod', shippingAddress: { ...address, city: 'Pune' },
  })).status, 409);
  const other = await product(2);
  assert.equal((await buy(other, key, bob)).status, 201);
  assert.equal((await buy(other, randomUUID(), bob)).status, 201);
});

test('different payloads racing on one key cannot commit both carts', async () => {
  const a = await product(), b = await product(), key = randomUUID();
  const results = await Promise.all([buy(a, key), buy(b, key)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal(await stock(a) + await stock(b), 1);
  assert.equal(await orderCount(a) + await orderCount(b), 1);
});

test('partial reservations roll back and malformed quantities or missing keys are rejected', async () => {
  const a = await product(), b = await product(0);
  assert.equal((await buy(a, undefined, alice, { items: [line(a), line(b)] })).status, 409);
  for (const qty of [0, -1, 1.5, '1junk']) {
    assert.equal((await buy(a, undefined, alice, { items: [line(a, qty)] })).status, 400);
  }
  const duplicate = { items: [line(a), line(a)] };
  assert.equal((await request('/orders/validate-cart', duplicate)).isValid, false);
  assert.equal((await buy(a, undefined, alice, duplicate)).status, 409);
  assert.equal((await request('/orders', { items: [line(a)], shippingAddress: address }, alice)).status, 400);
  assert.equal(await stock(a), 1);
  assert.equal(await orderCount(a), 0);
});

test('concurrent customer and admin cancellation restores inventory only once', async () => {
  const id = await product(), key = randomUUID();
  const { order } = await buy(id, key);
  const results = await Promise.all([cancel(order._id), advance(order._id, 'cancelled'), cancel(order._id)]);
  assert.ok(results.every(r => r.status === 200 && r.order.orderStatus === 'cancelled'));
  assert.equal(await stock(id), 1);
  assert.equal((await buy(id, key)).order.orderStatus, 'cancelled');
  assert.equal((await advance(order._id, 'processing')).status, 400);
  assert.equal(await stock(id), 1);
});

const sign = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');

async function checkout() {
  const sku = await product();
  const { order } = await buy(sku);
  const orderId = order._id;
  const initialized = await request('/payments/create-order', { orderId }, alice);
  assert.equal(initialized.status, 200);
  const { razorpayOrderId } = initialized;
  const razorpayPaymentId = 'pay_' + randomUUID();
  const payment = {
    id: razorpayPaymentId, order_id: razorpayOrderId, amount: order.totalAmountPaise,
    currency: 'INR', status: 'captured', captured: true,
  };
  const verify = (extra = {}) => request('/payments/verify', {
    orderId, razorpayOrderId, razorpayPaymentId,
    razorpaySignature: sign(process.env.RAZORPAY_KEY_SECRET, razorpayOrderId + '|' + razorpayPaymentId),
    ...extra,
  }, alice);
  return { sku, orderId, payment, verify };
}

function webhook(payment, eventId, event = 'payment.captured', signature) {
  const payload = { payment: { entity: payment } };
  if (event === 'order.paid') {
    payload.order = { entity: {
      id: payment.order_id, amount: payment.amount, currency: payment.currency, status: 'paid',
    } };
  }
  const body = { event, payload };
  return request('/payments/webhook', body, null, {
    'x-razorpay-signature': signature || sign(process.env.RAZORPAY_WEBHOOK_SECRET, JSON.stringify(body)),
    ...(eventId && { 'x-razorpay-event-id': eventId }),
  });
}

test('parallel verification, duplicate deliveries and order.paid settle only once', async () => {
  const { orderId, sku, payment, verify } = await checkout();
  const eventId = randomUUID();
  const results = await Promise.all([
    ...Array.from({ length: 8 }, () => webhook(payment, eventId)),
    webhook(payment, randomUUID(), 'order.paid'), verify(), verify(),
  ]);
  assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.status)));
  assert.equal(await WebhookEvent.countDocuments({ eventId }), 1);
  const webhookWins = await WebhookEvent.countDocuments({ order: orderId, processingNotes: 'verified' });
  const browserWins = results.filter(r => r.verificationStatus === 'verified').length;
  assert.equal(webhookWins + browserWins, 1);
  const order = await Order.findById(orderId);
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.orderStatus, 'processing');
  assert.equal(order.razorpayPaymentId, payment.id);
  assert.equal((await verify()).verificationStatus, 'already_paid');
  assert.equal((await verify({ razorpaySignature: 'invalid' })).status, 400);
  assert.equal((await cancel(orderId)).status, 409);
  assert.equal((await advance(orderId, 'cancelled')).status, 409);
  assert.equal((await advance(orderId, 'shipped')).status, 200);
  assert.equal((await advance(orderId, 'delivered')).status, 200);
  await webhook(payment, randomUUID(), 'payment.failed');
  await webhook({ ...payment, id: 'pay_other' }, randomUUID());
  await webhook(payment, randomUUID());
  const latest = await Order.findById(orderId);
  assert.equal(latest.orderStatus, 'delivered');
  assert.equal(latest.paymentStatus, 'paid');
  assert.equal(latest.razorpayPaymentId, payment.id);
  assert.equal(+latest.paidAt, +order.paidAt);
  assert.equal(await stock(sku), 0);
});

test('late first capture preserves shipment, even with missing webhook event ID', async () => {
  const { orderId, payment } = await checkout();
  await advance(orderId, 'processing');
  await advance(orderId, 'shipped');
  assert.equal((await cancel(orderId)).status, 400);
  assert.equal((await webhook(payment)).status, 200);
  assert.match((await webhook(payment)).message, /duplicate/);
  assert.equal(await WebhookEvent.countDocuments({ order: orderId }), 1);
  const order = await Order.findById(orderId);
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.orderStatus, 'shipped');
});

test('late payment never reopens a cancelled order and is flagged for reconciliation', async () => {
  const { orderId, sku, payment, verify } = await checkout();
  await cancel(orderId);
  assert.equal((await verify()).status, 409);
  const eventId = randomUUID();
  assert.equal((await webhook(payment, eventId)).status, 200);
  const event = await WebhookEvent.findOne({ eventId });
  assert.equal(event.status, 'ignored');
  assert.match(event.processingNotes, /Reconcile/);
  const order = await Order.findById(orderId);
  assert.equal(order.orderStatus, 'cancelled');
  assert.equal(order.paymentStatus, 'pending');
  assert.equal(await stock(sku), 1);
});

test('concurrent cancellation and capture result in one consistent outcome', async () => {
  const { orderId, sku, payment } = await checkout();
  const [cancelled, captured] = await Promise.all([cancel(orderId), webhook(payment, randomUUID())]);
  assert.equal(captured.status, 200);
  const order = await Order.findById(orderId);
  const result = [cancelled.status, order.orderStatus, order.paymentStatus, await stock(sku)];
  if (cancelled.status === 200) assert.deepEqual(result, [200, 'cancelled', 'pending', 1]);
  else assert.deepEqual(result, [409, 'processing', 'paid', 0]);
});

test('invalid, mismatched and non-capture events cannot mark an order paid', async () => {
  const { orderId, payment, verify } = await checkout();
  assert.equal((await verify({ razorpayOrderId: 'order_wrong' })).status, 400);
  assert.equal((await webhook(payment, randomUUID(), 'payment.captured', 'wrong')).status, 400);
  for (const mismatch of [{ amount: 1 }, { currency: 'USD' }, { status: 'authorized' }, { captured: false }]) {
    await webhook({ ...payment, ...mismatch }, randomUUID());
  }
  await webhook(payment, randomUUID(), 'payment.failed');
  assert.equal((await Order.findById(orderId)).paymentStatus, 'pending');
});

test('an interrupted webhook does not leave a processed event or a partial payment', async () => {
  const { orderId, payment } = await checkout();
  const eventId = randomUUID();
  const create = WebhookEvent.create;
  try {
    WebhookEvent.create = async () => { throw Object.assign(new Error('Test rollback'), { statusCode: 409 }); };
    assert.equal((await webhook(payment, eventId)).status, 409);
  } finally {
    WebhookEvent.create = create;
  }
  assert.equal((await Order.findById(orderId)).paymentStatus, 'pending');
  assert.equal(await WebhookEvent.countDocuments({ eventId }), 0);
  assert.equal((await webhook(payment, eventId)).status, 200);
  assert.equal((await Order.findById(orderId)).paymentStatus, 'paid');
});

test('a configured gateway must confirm capture and the same order before settlement', async () => {
  const { payment, verify, orderId } = await checkout();
  const { default: env } = await import('../src/config/env.js');
  const { getRazorpayInstance } = await import('../src/config/razorpay.js');
  env.RAZORPAY_KEY_ID = 'rzp_test_local_only';
  try {
    // Stub the SDK transport. No payment data ever leaves this process.
    const gateway = getRazorpayInstance();
    gateway.payments.fetch = async () => { throw new Error('Simulated outage'); };
    assert.equal((await verify()).status, 503);
    for (const mismatch of [{ status: 'authorized' }, { order_id: 'another' }, { amount: 1 }]) {
      gateway.payments.fetch = async () => ({ ...payment, ...mismatch });
      assert.equal((await verify()).status, 409);
    }
    assert.equal((await Order.findById(orderId)).paymentStatus, 'pending');
    gateway.payments.fetch = async () => payment;
    assert.equal((await verify()).verificationStatus, 'verified');
    assert.equal((await Order.findById(orderId)).paymentStatus, 'paid');
  } finally {
    env.RAZORPAY_KEY_ID = '';
    getRazorpayInstance();
  }
});

test('gateway initialization retries reuse one remote order after a lost response', async () => {
  const { order } = await buy(await product());
  const { default: env } = await import('../src/config/env.js');
  const { getRazorpayInstance } = await import('../src/config/razorpay.js');
  env.RAZORPAY_KEY_ID = 'rzp_test_local_only';
  try {
    let created = 0;
    let remote;
    const gateway = getRazorpayInstance();
    gateway.orders.all = async () => ({ items: remote ? [remote] : [] });
    gateway.orders.create = async data => {
      created++;
      remote = { ...data, id: 'order_local123' };
      throw new Error('Simulated response loss');
    };
    const initialize = () => request('/payments/create-order', { orderId: order._id }, alice);
    assert.equal((await initialize()).status, 502);
    const attempts = await Promise.all([initialize(), initialize(), initialize()]);
    assert.ok(attempts.every(r => r.razorpayOrderId === remote.id || r.code === 'PAYMENT_INITIALIZATION_IN_PROGRESS'));
    assert.equal((await initialize()).razorpayOrderId, remote.id);
    assert.equal(created, 1);
  } finally {
    env.RAZORPAY_KEY_ID = '';
    getRazorpayInstance();
  }
});
