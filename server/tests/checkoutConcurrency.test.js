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

const salePath = id => '/admin/flash-sales/' + id;
const launch = (id, units = 1, overrides = {}, token = admin) =>
  request(salePath(id), { units, pricePaise: 90000, durationMinutes: 30, ...overrides }, token);
const stop = (id, saleId, token = admin) =>
  request(salePath(id) + '/' + saleId, {}, token, {}, 'DELETE');
const get = path => request(path, undefined, null, {}, 'GET');
const read = async id => (await get('/products/' + id)).product;
const quoted = (id, price = 90000) => ({ items: [{ ...line(id), expectedPricePaise: price }] });

test('only an admin can launch and stop a valid sale, concurrent launches cannot overlap', async () => {
  const id = await product(3);
  assert.equal((await read(id)).flashSale, undefined);
  assert.equal((await launch(id, 1, {}, null)).status, 401);
  assert.equal((await launch(id, 1, {}, bob)).status, 403);
  for (const invalid of [{ pricePaise: 0 }, { units: 1.5 }, { durationMinutes: 0 }, { durationMinutes: 1441 }]) {
    assert.equal((await launch(id, 1, invalid)).status, 400);
  }
  assert.equal((await launch(id, 4)).status, 409);
  assert.equal((await launch(id, 1, { pricePaise: 149900 })).status, 409);
  const results = await Promise.all([launch(id, 2), launch(id, 2)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const sale = (await read(id)).flashSale;
  assert.equal(sale.remaining, 2);
  assert.equal((await stop(id, sale._id, alice)).status, 403);
  assert.equal((await request('/products/' + id, { stock: 4 }, admin, {}, 'PATCH')).status, 409);
  assert.equal((await request('/products/' + id, {}, admin, {}, 'DELETE')).status, 409);
  assert.equal((await stop(id, sale._id)).status, 200);
  assert.equal((await read(id)).pricePaise, 149900);
  assert.equal(await stock(id), 3);
});

test('server quotes the discount everywhere and rejects stale, oversized or manipulated carts', async () => {
  const id = await product(5);
  await launch(id, 2);
  const deal = await read(id);
  assert.equal(deal.pricePaise, 90000);
  assert.equal(deal.stock, 2);
  assert.equal((await get('/products?sort=price-asc&limit=1')).products[0]._id, id);
  assert.equal((await get('/products?flashOnly=true')).products[0]._id, id);
  const cart = await request('/orders/validate-cart', { items: [line(id, 2)] });
  assert.equal(cart.subtotalPaise, 180000);
  assert.equal(cart.items[0].product.flashSale.remaining, 2);
  assert.ok(cart.serverTime);
  assert.equal((await request('/recommendations/interactions',{eventType:'view',productId:id},alice)).status,201);
  const recommendations = await request('/recommendations/recently-viewed?limit=8',undefined,alice,{},'GET');
  const pick = recommendations.items.find(item=>item.product._id===id);
  assert.ok(pick, 'fixture product should be recommended');
  assert.equal(pick.product.pricePaise,90000);
  assert.equal(pick.product.flashSale.remaining,2);
  assert.equal((await get('/products?includeInactive=true')).status,401);
  assert.equal((await request('/products?includeInactive=true',undefined,bob,{},'GET')).status,403);
  assert.equal((await buy(id, randomUUID(), alice, quoted(id, 100))).status, 409);
  assert.equal((await buy(id, randomUUID(), alice, { items: [line(id), line(id, 2)] })).status, 409);
  await Product.updateOne({ _id: id }, { 'flashSale.endsAt': new Date(0) });
  assert.equal((await buy(id, randomUUID(), alice, quoted(id))).status, 409);
  assert.equal(await stock(id), 5);
  assert.equal((await read(id)).pricePaise, 149900);
  assert.equal((await read(id)).flashSale, undefined);
  assert.equal((await get('/products?flashOnly=true')).totalProducts, 0);
});

test('100 shoppers compete for 10 discounts, 5 regular units remain untouched', async () => {
  const { placeOrder } = await import('../src/services/orderLifecycle.service.js');
  const id = await product(15);
  await launch(id, 10);
  const attempts = await Promise.allSettled(Array.from({ length: 100 }, () =>
    placeOrder(new mongoose.Types.ObjectId(), randomUUID(), { ...quoted(id), shippingAddress: address })));
  const wins = attempts.filter(r => r.status === 'fulfilled');
  assert.equal(wins.length, 10);
  assert.ok(wins.every(r => r.value.order.subtotalPaise === 90000));
  assert.equal(attempts.filter(r => r.reason?.statusCode === 409).length, 90);
  assert.equal(await orderCount(id), 10);
  assert.equal(await stock(id), 5);
  const after = await read(id);
  assert.equal(after.flashSale.remaining, 0);
  assert.equal(after.pricePaise, 149900);
  assert.equal((await buy(id, randomUUID(), bob, quoted(id, 149900))).status, 201);
  await stop(id, after.flashSale._id);
});

test('abandoned mixed carts release once, keep replay history and never refill a replacement sale', async () => {
  const id = await product(4);
  const second = await product();
  const first = (await launch(id, 2)).product.flashSale._id;
  const key = randomUUID();
  const changes = { items: [line(id), line(second)] };
  const { order } = await buy(id, key, alice, changes);
  assert.ok(Date.parse(order.reservationExpiresAt) > Date.now());
  assert.equal((await advance(order._id, 'processing')).status, 409);
  await stop(id, first);
  await launch(id, 1);
  assert.equal((await stop(id, first)).status, 409);
  await Order.updateOne({ _id: order._id }, { reservationExpiresAt: new Date(0) });
  assert.equal((await request('/payments/create-order', { orderId: order._id }, alice)).status, 409);
  await Promise.all([read(id), read(id), cancel(order._id)]);
  assert.equal(await stock(id), 4);
  assert.equal(await stock(second), 1);
  assert.equal((await read(id)).flashSale.remaining, 1);
  assert.equal((await buy(id, key, alice, changes)).order.orderStatus, 'cancelled');
  assert.equal(await orderCount(id), 1);
});

test('expiry replenishes a running allocation and excludes COD, completed demo and settled orders', async () => {
  const id = await product(5);
  await launch(id, 5);
  const { order } = await buy(id);
  const cod = (await buy(id, randomUUID(), alice, { paymentMethod: 'cod' })).order;
  assert.equal(cod.reservationExpiresAt, undefined);
  const demo = (await buy(id, randomUUID(), alice, { paymentMethod: 'demo', demoPaymentMethod: 'card' })).order;
  const completed = await request('/payments/demo/complete', { orderId: demo._id, demoPaymentMethod: 'card' }, alice);
  assert.equal(completed.status, 200);
  assert.equal(completed.order.reservationExpiresAt, undefined);
  const paid = (await buy(id)).order;
  const gateway = await request('/payments/create-order', { orderId: paid._id }, alice);
  const payment = { id: 'pay_' + randomUUID(), order_id: gateway.razorpayOrderId,
    amount: 90000, status: 'captured', currency: 'INR', captured: true };
  assert.equal((await webhook(payment, randomUUID())).status, 200);
  assert.equal((await Order.findById(paid._id)).reservationExpiresAt, undefined);
  await Order.updateOne({ _id: order._id }, { reservationExpiresAt: new Date(0) });
  await Promise.all([read(id), read(id)]);
  assert.equal((await read(id)).flashSale.remaining, 2);
  assert.equal(await stock(id), 2);
  assert.equal((await Order.findById(order._id)).orderStatus, 'cancelled');
  assert.equal((await Order.findById(paid._id)).paymentStatus, 'paid');
});

test('a gateway capture racing expiry cannot create a paid order with released stock', async () => {
  const id = await product();
  await launch(id);
  const { order } = await buy(id);
  const gateway = await request('/payments/create-order', { orderId: order._id }, alice);
  const payment = { id: 'pay_' + randomUUID(), order_id: gateway.razorpayOrderId,
    amount: 90000, status: 'captured', currency: 'INR', captured: true };
  await Order.updateOne({ _id: order._id }, { reservationExpiresAt: new Date(0) });
  const event = randomUUID();
  await Promise.all([read(id), webhook(payment, event)]);
  const final = await Order.findById(order._id);
  const available = final.orderStatus === 'cancelled' ? 1 : 0;
  assert.equal(final.paymentStatus === 'paid', available === 0);
  assert.equal(await stock(id), available);
  assert.equal((await read(id)).flashSale.remaining, available);
  const audit = await WebhookEvent.findOne({ eventId: event });
  assert.equal(audit.status, available ? 'ignored' : 'processed');
});

test('an open mixed order protects every product needed for restocking', async () => {
  const first = await product();
  const second = await product();
  await launch(first);
  const { order } = await buy(first, randomUUID(), alice, { items: [line(first), line(second)] });
  assert.equal((await request('/products/' + second, {}, admin, {}, 'DELETE')).status, 409);
  await cancel(order._id);
  assert.equal(await stock(second), 1);
  assert.equal((await request('/products/' + second, {}, admin, {}, 'DELETE')).status, 200);
});
