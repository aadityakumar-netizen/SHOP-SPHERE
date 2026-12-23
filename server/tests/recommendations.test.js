import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';

import {
  buildTfIdfIndex,
  cosineSimilarity,
  computeProductSimilarity,
  priceProximity,
} from '../src/services/recommendations/similarity.service.js';
import {
  computeRecencyDecay,
  isEligibleOrder,
  sanitizeSearchQuery,
  buildUserBehaviourProfile,
} from '../src/services/recommendations/behaviour.service.js';
let computeItemCoOccurrence;
import {
  rankHybridRecommendations,
  applyCategoryDiversity,
} from '../src/services/recommendations/ranking.service.js';
let clearRecommendationCache;

let database, server, baseUrl;
let app, User, Product, Order, UserInteraction;
let createGuestSessionToken, verifyGuestSessionToken;
let alice, bob, carol, aliceToken, bobToken, carolToken;
let catalog;

const shippingAddress = {
  fullName: 'Test Shopper',
  phone: '9876543210',
  street: '10 Test Street',
  city: 'Delhi',
  state: 'Delhi',
  postalCode: '110001',
};

async function apiReq(path, { method = 'GET', token = null, guestToken = null, headers = {}, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(guestToken && { 'X-Guest-Session': guestToken }),
      ...headers,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const json = await res.json();
  return { status: res.status, headers: res.headers, body: json };
}

async function seedProducts() {
  const docs = [
    {
      name: 'PulsePro Wireless Headphones ANC',
      category: 'Audio',
      description: 'Active noise cancelling wireless Bluetooth headphones with deep bass and 40 hour battery.',
      pricePaise: 149900,
      imageUrl: '/audio1.jpg',
      stock: 15,
      rating: 4.8,
      numReviews: 120,
    },
    {
      name: 'SonicWave Wireless Earbuds ANC',
      category: 'Audio',
      description: 'Compact wireless Bluetooth earbuds with active noise cancellation and crisp bass.',
      pricePaise: 129900,
      imageUrl: '/audio2.jpg',
      stock: 20,
      rating: 4.6,
      numReviews: 95,
    },
    {
      name: 'StudioBeat Portable Speaker',
      category: 'Audio',
      description: 'Waterproof portable Bluetooth speaker with stereo sound and long battery life.',
      pricePaise: 199900,
      imageUrl: '/audio3.jpg',
      stock: 12,
      rating: 4.5,
      numReviews: 60,
    },
    {
      name: 'OptiShot Mirrorless Camera 4K',
      category: 'Photography',
      description: 'Mirrorless digital camera with 4K video recording, fast autofocus, and crisp lens.',
      pricePaise: 549900,
      imageUrl: '/cam1.jpg',
      stock: 8,
      rating: 4.9,
      numReviews: 88,
    },
    {
      name: 'SteadyGrip Carbon Camera Tripod',
      category: 'Photography',
      description: 'Lightweight carbon tripod for DSLR and mirrorless cameras with fluid ball head.',
      pricePaise: 249900,
      imageUrl: '/cam2.jpg',
      stock: 18,
      rating: 4.7,
      numReviews: 54,
    },
    {
      name: 'LumaRing LED Studio Light',
      category: 'Photography',
      description: 'Adjustable color temperature studio LED light kit for portrait photography and video.',
      pricePaise: 179900,
      imageUrl: '/cam3.jpg',
      stock: 10,
      rating: 4.4,
      numReviews: 40,
    },
    {
      name: 'Apex Fit Pro Smartwatch',
      category: 'Wearables',
      description: 'AMOLED fitness smartwatch with heart rate, SpO2 monitoring, and GPS tracking.',
      pricePaise: 299900,
      imageUrl: '/watch1.jpg',
      stock: 22,
      rating: 4.8,
      numReviews: 190,
    },
    {
      name: 'VoltCharge 65W GaN Charger',
      category: 'Accessories',
      description: 'Compact USB-C fast charging adapter compatible with laptops, tablets, and phones.',
      pricePaise: 99900,
      imageUrl: '/acc1.jpg',
      stock: 30,
      rating: 4.7,
      numReviews: 110,
    },
    {
      name: 'ShieldSleeve Laptop Case',
      category: 'Accessories',
      description: 'Shockproof water resistant neoprene laptop sleeve with zipper pouch.',
      pricePaise: 79900,
      imageUrl: '/acc2.jpg',
      stock: 25,
      rating: 4.3,
      numReviews: 30,
    },
    {
      name: 'OutOfStock Audio Headset',
      category: 'Audio',
      description: 'Wireless Bluetooth noise cancelling headset currently sold out.',
      pricePaise: 149900,
      imageUrl: '/oos.jpg',
      stock: 0,
      rating: 5.0,
      numReviews: 500,
    },
    {
      name: 'Inactive Discontinued Camera',
      category: 'Photography',
      description: 'Mirrorless camera no longer listed on the storefront.',
      pricePaise: 499900,
      imageUrl: '/inactive.jpg',
      stock: 50,
      isActive: false,
      rating: 5.0,
      numReviews: 500,
    },
  ];
  const created = await Product.create(docs);
  return Object.fromEntries(created.map((p) => [p.name, p]));
}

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
    NODE_ENV: 'test',
    MONGODB_URI: database.getUri('shopsphere_rec_test'),
    JWT_SECRET: randomUUID() + '-' + randomUUID(),
    CLIENT_URL: 'https://shop-sphere-beryl-tau.vercel.app',
    RAZORPAY_KEY_ID: '',
    RAZORPAY_KEY_SECRET: randomUUID(),
    RAZORPAY_WEBHOOK_SECRET: randomUUID(),
    RESEND_API_KEY: '',
    EMAIL_FROM: '',
  });

  ({ default: app } = await import('../src/app.js'));
  ({ default: User } = await import('../src/models/User.js'));
  ({ default: Product } = await import('../src/models/Product.js'));
  ({ default: Order } = await import('../src/models/Order.js'));
  ({ default: UserInteraction } = await import('../src/models/UserInteraction.js'));
  ({ createGuestSessionToken, verifyGuestSessionToken } = await import('../src/utils/guestSession.js'));
  ({ clearRecommendationCache } = await import('../src/services/recommendations/recommendation.service.js'));
  ({ computeItemCoOccurrence } = await import('../src/services/recommendations/collaborative.service.js'));

  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Product.init(), User.init(), Order.init(), UserInteraction.init()]);

  const makeUser = async (name) => {
    const u = await User.create({
      name,
      email: `${name}@example.com`,
      passwordHash: randomUUID(),
    });
    return { user: u, token: u.generateAuthToken() };
  };
  ({ user: alice, token: aliceToken } = await makeUser('alice'));
  ({ user: bob, token: bobToken } = await makeUser('bob'));
  ({ user: carol, token: carolToken } = await makeUser('carol'));

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await database?.stop();
});

beforeEach(async () => {
  clearRecommendationCache();
  await Promise.all([
    Product.deleteMany({}),
    Order.deleteMany({}),
    UserInteraction.deleteMany({}),
    User.updateMany({}, { $set: { personalizationEnabled: true, personalizationClearedAt: null } }),
  ]);
  catalog = await seedProducts();
});

// ======================== PURE ALGORITHM UNIT TESTS ========================

test('content similarity ranks matching items higher and tolerates missing brand/tags/attributes', () => {
  const list = Object.values(catalog).filter((p) => p.isActive);
  const index = buildTfIdfIndex(list);
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const earbuds = catalog['SonicWave Wireless Earbuds ANC'];
  const tripod = catalog['SteadyGrip Carbon Camera Tripod'];

  const simAudio = computeProductSimilarity(headphones, earbuds, index);
  const simCross = computeProductSimilarity(headphones, tripod, index);

  assert.ok(simAudio.score > simCross.score, `Expected audio (${simAudio.score}) > tripod (${simCross.score})`);
  assert.equal(simAudio.sameCategory, true);
  assert.equal(simCross.sameCategory, false);
  assert.equal(cosineSimilarity(new Map(), new Map()), 0);
});

test('priceProximity returns 1.0 for identical prices (e.g. Rs 1 demo catalog) and decays with price gap', () => {
  assert.equal(priceProximity(100, 100), 1);
  assert.equal(priceProximity(undefined, 100), 0.5);
  assert.ok(priceProximity(149900, 129900) > priceProximity(149900, 999900));
});

test('recency decay halves cleanly at configured half-life and clamps future dates', () => {
  const now = new Date('2026-12-23T00:00:00Z');
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const future = new Date(now.getTime() + 60 * 1000);

  assert.equal(computeRecencyDecay(now, now, 14), 1);
  assert.equal(computeRecencyDecay(future, now, 14), 1);
  assert.ok(Math.abs(computeRecencyDecay(fourteenDaysAgo, now, 14) - 0.5) < 1e-6);
  assert.ok(computeRecencyDecay(fourteenDaysAgo, now, 14) < computeRecencyDecay(now, now, 14));
});

test('behaviour weighting prioritizes purchases over cart over view and tempers removals', () => {
  const products = Object.values(catalog);
  const productsById = new Map(products.map((p) => [String(p._id), p]));
  const tfidfIndex = buildTfIdfIndex(products);
  const now = new Date();
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const camera = catalog['OptiShot Mirrorless Camera 4K'];

  const profile = buildUserBehaviourProfile({
    interactions: [
      { eventType: 'view', product: camera._id, createdAt: now },
      { eventType: 'add_to_cart', product: headphones._id, createdAt: now },
    ],
    orders: [],
    productsById,
    tfidfIndex,
    now,
  });

  assert.equal(profile.topCategory, 'audio');
  assert.ok(profile.categoryAffinity.get('audio') > profile.categoryAffinity.get('photography'));

  // Remove from cart reduces affinity
  const profileAfterRemoval = buildUserBehaviourProfile({
    interactions: [
      { eventType: 'view', product: camera._id, createdAt: now },
      { eventType: 'add_to_cart', product: headphones._id, createdAt: now },
      { eventType: 'remove_from_cart', product: headphones._id, createdAt: now },
    ],
    orders: [],
    productsById,
    tfidfIndex,
    now,
  });
  assert.ok(
    profileAfterRemoval.productAffinity.get(String(headphones._id)) <
      profile.productAffinity.get(String(headphones._id))
  );
});

test('eligible order rules exclude cancelled, failed, unpaid razorpay, and demo transactions', () => {
  assert.equal(isEligibleOrder({ paymentMethod: 'cod', orderStatus: 'placed', paymentStatus: 'pending' }), true);
  assert.equal(isEligibleOrder({ paymentMethod: 'cod', orderStatus: 'delivered', paymentStatus: 'pending' }), true);
  assert.equal(isEligibleOrder({ paymentMethod: 'cod', orderStatus: 'cancelled', paymentStatus: 'pending' }), false);
  assert.equal(isEligibleOrder({ paymentMethod: 'razorpay', orderStatus: 'processing', paymentStatus: 'paid' }), true);
  assert.equal(isEligibleOrder({ paymentMethod: 'razorpay', orderStatus: 'placed', paymentStatus: 'pending' }), false);
  assert.equal(isEligibleOrder({ paymentMethod: 'razorpay', orderStatus: 'processing', paymentStatus: 'failed' }), false);
  assert.equal(isEligibleOrder({ paymentMethod: 'demo', orderStatus: 'delivered', paymentStatus: 'paid' }), false);
  assert.equal(isEligibleOrder({ paymentMethod: 'razorpay', orderStatus: 'cancelled', paymentStatus: 'paid' }), false);
});

test('collaborative co-occurrence enforces minimum support and co-occurrence thresholds', () => {
  const sparse = computeItemCoOccurrence('A', [new Set(['A', 'B'])], { minSupport: 2, minCoOccurrence: 2 });
  assert.equal(sparse.scores.size, 0);

  const valid = computeItemCoOccurrence(
    'A',
    [new Set(['A', 'B']), new Set(['A', 'B', 'C']), new Set(['C', 'D'])],
    { minSupport: 2, minCoOccurrence: 2 }
  );
  assert.ok(valid.scores.has('B'));
  assert.equal(valid.scores.has('C'), false);
  assert.ok(Math.abs(valid.scores.get('B') - 1) < 1e-6);
});

test('hybrid ranking is deterministic and respects category diversity cap', () => {
  const products = Object.values(catalog);
  const tfidfIndex = buildTfIdfIndex(products);
  const run1 = rankHybridRecommendations({ products, tfidfIndex, limit: 6 });
  const run2 = rankHybridRecommendations({ products, tfidfIndex, limit: 6 });
  assert.deepEqual(run1.map((x) => String(x.product._id)), run2.map((x) => String(x.product._id)));

  const sameCat = products.filter((p) => p.category === 'Audio' && p.isActive && p.stock > 0);
  const mixed = [...sameCat, catalog['OptiShot Mirrorless Camera 4K'], catalog['Apex Fit Pro Smartwatch']];
  const scored = mixed.map((product, i) => ({ product, score: 1 - i * 0.05 }));
  const diversified = applyCategoryDiversity(scored, 4, 2);
  const audioCount = diversified.filter((d) => d.product.category === 'Audio').length;
  assert.equal(audioCount, 2);
});

test('guest session tokens reject raw UUIDs, tampering, and verify legitimately signed tokens', () => {
  const { guestId, token } = createGuestSessionToken();
  assert.equal(verifyGuestSessionToken(guestId), null);
  assert.equal(verifyGuestSessionToken(randomUUID()), null);
  assert.equal(verifyGuestSessionToken(token), guestId);
  assert.equal(verifyGuestSessionToken(token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a')), null);
  assert.equal(verifyGuestSessionToken(''), null);
});

test('search query sanitization strips PII emails and long numeric sequences', () => {
  const cleaned = sanitizeSearchQuery('Wireless Headphones contact test@example.com 9876543210');
  assert.equal(cleaned.includes('@'), false);
  assert.equal(cleaned.includes('9876543210'), false);
  assert.ok(cleaned.includes('wireless headphones'));
});

// ======================== HTTP + MONGODB INTEGRATION TESTS ========================

test('cold-start returns active in-stock items only (excludes out-of-stock and inactive)', async () => {
  const res = await apiReq('/recommendations/personalized?limit=12');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.personalized, false);
  assert.ok(res.body.items.length > 0);
  const names = res.body.items.map((i) => i.product.name);
  assert.equal(names.includes('OutOfStock Audio Headset'), false);
  assert.equal(names.includes('Inactive Discontinued Camera'), false);
});

test('different user behaviours produce meaningfully different personalized recommendations', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const speaker = catalog['StudioBeat Portable Speaker'];
  const camera = catalog['OptiShot Mirrorless Camera 4K'];
  const tripod = catalog['SteadyGrip Carbon Camera Tripod'];

  await apiReq('/recommendations/interactions', {
    method: 'POST', token: aliceToken, body: { eventType: 'view', productId: String(headphones._id) },
  });
  await apiReq('/recommendations/interactions', {
    method: 'POST', token: aliceToken, body: { eventType: 'add_to_cart', productId: String(speaker._id) },
  });
  await apiReq('/recommendations/interactions', {
    method: 'POST', token: aliceToken, body: { eventType: 'search', searchQuery: 'wireless audio bluetooth' },
  });

  await apiReq('/recommendations/interactions', {
    method: 'POST', token: bobToken, body: { eventType: 'view', productId: String(camera._id) },
  });
  await apiReq('/recommendations/interactions', {
    method: 'POST', token: bobToken, body: { eventType: 'add_to_cart', productId: String(tripod._id) },
  });
  await apiReq('/recommendations/interactions', {
    method: 'POST', token: bobToken, body: { eventType: 'search', searchQuery: 'mirrorless camera lens' },
  });

  const aliceRec = await apiReq('/recommendations/personalized?limit=4', { token: aliceToken });
  const bobRec = await apiReq('/recommendations/personalized?limit=4', { token: bobToken });

  assert.equal(aliceRec.body.personalized, true);
  assert.equal(bobRec.body.personalized, true);
  assert.notDeepEqual(
    aliceRec.body.items.slice(0, 2).map((i) => i.product.category),
    bobRec.body.items.slice(0, 2).map((i) => i.product.category)
  );
  assert.equal(aliceRec.body.items[0].product.category, 'Audio');
  assert.equal(bobRec.body.items[0].product.category, 'Photography');
});

test('duplicate interaction prevention and concurrent submission handling', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const results = await Promise.all(
    Array.from({ length: 15 }, () =>
      apiReq('/recommendations/interactions', {
        method: 'POST',
        token: aliceToken,
        body: { eventType: 'view', productId: String(headphones._id) },
      })
    )
  );

  assert.ok(results.every((r) => r.status === 200 || r.status === 201));
  const createdCount = results.filter((r) => r.body.recorded === true).length;
  const dedupedCount = results.filter((r) => r.body.deduplicated === true).length;
  assert.equal(createdCount, 1);
  assert.equal(dedupedCount, 14);
  assert.equal(await UserInteraction.countDocuments({ user: alice._id }), 1);
});

test('forged client purchase event is rejected with 400', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const res = await apiReq('/recommendations/interactions', {
    method: 'POST',
    token: aliceToken,
    body: { eventType: 'purchase', productId: String(headphones._id) },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
});

test('FBT uses verified eligible orders only and ignores cancelled/failed/unpaid/demo orders', async () => {
  const camera = catalog['OptiShot Mirrorless Camera 4K'];
  const tripod = catalog['SteadyGrip Carbon Camera Tripod'];
  const light = catalog['LumaRing LED Studio Light'];

  const createOrder = (user, items, extra) =>
    Order.create({
      user: user._id,
      orderItems: items.map((p) => ({
        product: p._id,
        name: p.name,
        imageUrl: p.imageUrl,
        quantity: 1,
        pricePaise: p.pricePaise,
        lineTotalPaise: p.pricePaise,
      })),
      shippingAddress,
      subtotalPaise: items.reduce((s, p) => s + p.pricePaise, 0),
      shippingPaise: 0,
      totalAmountPaise: items.reduce((s, p) => s + p.pricePaise, 0),
      ...extra,
    });

  // Illegitimate orders for camera + light (should NEVER count!)
  await createOrder(alice, [camera, light], { paymentMethod: 'razorpay', paymentStatus: 'pending', orderStatus: 'placed' });
  await createOrder(bob, [camera, light], { paymentMethod: 'razorpay', paymentStatus: 'failed', orderStatus: 'placed' });
  await createOrder(carol, [camera, light], { paymentMethod: 'demo', paymentStatus: 'paid', orderStatus: 'delivered' });
  await createOrder(alice, [camera, light], { paymentMethod: 'cod', paymentStatus: 'pending', orderStatus: 'cancelled' });

  const fallbackRes = await apiReq(`/recommendations/frequently-bought-together/${camera._id}?limit=4`);
  assert.equal(fallbackRes.status, 200);
  assert.equal(fallbackRes.body.basis, 'related_fallback');

  // Now add 2 legitimate orders (1 paid Razorpay + 1 valid COD) for camera + tripod
  await createOrder(alice, [camera, tripod], { paymentMethod: 'razorpay', paymentStatus: 'paid', orderStatus: 'processing' });
  await createOrder(bob, [camera, tripod], { paymentMethod: 'cod', paymentStatus: 'pending', orderStatus: 'placed' });
  clearRecommendationCache();

  const verifiedRes = await apiReq(`/recommendations/frequently-bought-together/${camera._id}?limit=4`);
  assert.equal(verifiedRes.status, 200);
  assert.equal(verifiedRes.body.basis, 'co_purchase');
  assert.equal(verifiedRes.body.items[0].product.name, tripod.name);
  assert.equal(verifiedRes.body.items[0].reason, 'Frequently purchased together');
});

test('guest session security blocks unsigned UUID spoofing and isolates accounts', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const camera = catalog['OptiShot Mirrorless Camera 4K'];

  // Raw unsigned UUID must not be accepted
  const spoofAttempt = await apiReq('/recommendations/interactions', {
    method: 'POST',
    headers: { 'X-Guest-Id': randomUUID() },
    body: { eventType: 'view', productId: String(headphones._id) },
  });
  assert.equal(spoofAttempt.status, 401);

  // Issue two genuine signed guest tokens
  const g1 = await apiReq('/recommendations/guest-session', { method: 'POST' });
  const g2 = await apiReq('/recommendations/guest-session', { method: 'POST' });
  assert.equal(g1.status, 201);
  assert.equal(g2.status, 201);

  await apiReq('/recommendations/interactions', {
    method: 'POST',
    guestToken: g1.body.guestSessionToken,
    body: { eventType: 'view', productId: String(headphones._id) },
  });
  await apiReq('/recommendations/interactions', {
    method: 'POST',
    guestToken: g2.body.guestSessionToken,
    body: { eventType: 'view', productId: String(camera._id) },
  });

  // Guest 1 only sees headphones in recently viewed; Guest 2 only sees camera
  const r1 = await apiReq('/recommendations/recently-viewed', { guestToken: g1.body.guestSessionToken });
  const r2 = await apiReq('/recommendations/recently-viewed', { guestToken: g2.body.guestSessionToken });
  assert.deepEqual(r1.body.items.map((i) => i.product.name), [headphones.name]);
  assert.deepEqual(r2.body.items.map((i) => i.product.name), [camera.name]);

  // Authenticated user sending a guest token MUST remain isolated to their own account
  const aliceWithGuestHeader = await apiReq('/recommendations/recently-viewed', {
    token: aliceToken,
    guestToken: g1.body.guestSessionToken,
  });
  assert.equal(aliceWithGuestHeader.body.items.length, 0);

  // Guest 2 deleting history cannot affect Guest 1
  await apiReq('/recommendations/history', { method: 'DELETE', guestToken: g2.body.guestSessionToken });
  const r1After = await apiReq('/recommendations/recently-viewed', { guestToken: g1.body.guestSessionToken });
  const r2After = await apiReq('/recommendations/recently-viewed', { guestToken: g2.body.guestSessionToken });
  assert.equal(r1After.body.items.length, 1);
  assert.equal(r2After.body.items.length, 0);

  // Invalid bearer token returns 401 and never falls back to guest
  const invalidAuth = await apiReq('/recommendations/personalized', {
    token: 'not-a-valid-jwt',
    guestToken: g1.body.guestSessionToken,
  });
  assert.equal(invalidAuth.status, 401);
});

test('clear history and opt-out immediately invalidate cache and block past order signals', async () => {
  const camera = catalog['OptiShot Mirrorless Camera 4K'];

  await Order.create({
    user: alice._id,
    orderItems: [{
      product: camera._id,
      name: camera.name,
      imageUrl: camera.imageUrl,
      quantity: 1,
      pricePaise: camera.pricePaise,
      lineTotalPaise: camera.pricePaise,
    }],
    shippingAddress,
    subtotalPaise: camera.pricePaise,
    shippingPaise: 0,
    totalAmountPaise: camera.pricePaise,
    paymentMethod: 'razorpay',
    paymentStatus: 'paid',
    orderStatus: 'processing',
  });

  // Prime cache
  const beforeClear = await apiReq('/recommendations/personalized?limit=4', { token: aliceToken });
  assert.equal(beforeClear.body.personalized, true);

  // Clear history — must invalidate cache AND hide prior order from personalization
  const del = await apiReq('/recommendations/history', { method: 'DELETE', token: aliceToken });
  assert.equal(del.status, 200);
  assert.equal(await Order.countDocuments({ user: alice._id }), 1); // Real order preserved!

  const afterClear = await apiReq('/recommendations/personalized?limit=4', { token: aliceToken });
  assert.equal(afterClear.body.personalized, false);
  assert.equal(afterClear.body.signalCount, 0);

  // Disable personalization — stops tracking & returns non-personalized items
  const prefOff = await apiReq('/recommendations/preferences', {
    method: 'PATCH', token: aliceToken, body: { personalizationEnabled: false },
  });
  assert.equal(prefOff.status, 200);
  assert.equal(prefOff.body.preferences.personalizationEnabled, false);

  const blockedTrack = await apiReq('/recommendations/interactions', {
    method: 'POST', token: aliceToken, body: { eventType: 'view', productId: String(camera._id) },
  });
  assert.equal(blockedTrack.body.recorded, false);
  assert.equal(blockedTrack.body.reason, 'personalization_disabled');

  const disabledRec = await apiReq('/recommendations/personalized?limit=4', { token: aliceToken });
  assert.equal(disabledRec.body.personalized, false);
  assert.equal(disabledRec.body.personalizationEnabled, false);
});

test('empty catalog and DB errors degrade gracefully without crashing API', async () => {
  await Product.deleteMany({});
  clearRecommendationCache();
  const emptyRes = await apiReq('/recommendations/personalized?limit=4');
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(emptyRes.body.items, []);

  // Simulate DB outage
  const origFind = Product.find;
  Product.find = () => { throw new Error('Simulated DB error'); };
  try {
    clearRecommendationCache();
    const failPers = await apiReq('/recommendations/personalized?limit=4');
    assert.equal(failPers.status, 200);
    assert.equal(failPers.body.basis, 'degraded_fallback');
    const failTrend = await apiReq('/recommendations/trending?limit=4');
    assert.equal(failTrend.status, 200);
    assert.equal(failTrend.body.basis, 'degraded_fallback');
  } finally {
    Product.find = origFind;
  }
});

test('large interaction history stays bounded and fast', async () => {
  const products = Object.values(catalog).filter((p) => p.isActive && p.stock > 0);
  const docs = Array.from({ length: 400 }, (_, i) => ({
    user: alice._id,
    eventType: i % 5 === 0 ? 'add_to_cart' : 'view',
    product: products[i % products.length]._id,
    category: products[i % products.length].category,
    dedupeKey: `bulk:${i}:${randomUUID()}`,
    createdAt: new Date(Date.now() - (i % 60) * 60 * 60 * 1000),
  }));
  await UserInteraction.insertMany(docs);

  const started = performance.now();
  const res = await apiReq('/recommendations/personalized?limit=8', { token: aliceToken });
  const elapsedMs = performance.now() - started;

  assert.equal(res.status, 200);
  assert.equal(res.body.personalized, true);
  assert.equal(res.body.items.length, 8);
  assert.ok(elapsedMs < 2000, `Expected bounded response under 2s, got ${elapsedMs.toFixed(1)}ms`);
});

test('CORS allows X-Guest-Session on trusted origin and blocks untrusted origin', async () => {
  const ok = await fetch(`${baseUrl}/recommendations/trending`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://shop-sphere-beryl-tau.vercel.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type, X-Guest-Session',
    },
  });
  assert.equal(ok.status, 204);
  assert.ok((ok.headers.get('access-control-allow-headers') || '').includes('X-Guest-Session'));

  const blocked = await fetch(`${baseUrl}/recommendations/trending`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
});


test('cached personalized results hydrate live stock/price and exclude newly out-of-stock items', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const earbuds = catalog['SonicWave Wireless Earbuds ANC'];

  // Prime personalized cache for alice
  const first = await apiReq('/recommendations/personalized?limit=6', { token: aliceToken });
  assert.equal(first.status, 200);
  assert.ok(first.body.items.some((i) => i.product._id === String(headphones._id)));

  // Mutate stock to 0 and price on another product WITHOUT clearing cache
  await Product.findByIdAndUpdate(headphones._id, { $set: { stock: 0 } });
  await Product.findByIdAndUpdate(earbuds._id, { $set: { pricePaise: 155500 } });

  const second = await apiReq('/recommendations/personalized?limit=6', { token: aliceToken });
  assert.equal(second.status, 200);
  assert.equal(
    second.body.items.some((i) => i.product._id === String(headphones._id)),
    false,
    'Newly out-of-stock item must be excluded immediately even on cache hit'
  );
  const updatedEarbuds = second.body.items.find((i) => i.product._id === String(earbuds._id));
  if (updatedEarbuds) {
    assert.equal(updatedEarbuds.product.pricePaise, 155500, 'Price must reflect live MongoDB value');
  }
});

test('search sanitizer removes URLs and spaced/dashed phone numbers', () => {
  const cleaned = sanitizeSearchQuery('Call +91 98765-43210 or visit https://evil.example/foo headphones');
  assert.equal(cleaned.includes('98765'), false);
  assert.equal(cleaned.includes('http'), false);
  assert.ok(cleaned.includes('headphones'));
});

test('trending deduplicates repeated actor events inside window to prevent spam inflation', async () => {
  const headphones = catalog['PulsePro Wireless Headphones ANC'];
  const camera = catalog['OptiShot Mirrorless Camera 4K'];
  const now = Date.now();

  // Single actor spamming 10 views across different buckets on camera
  const spam = Array.from({ length: 10 }, (_, i) => ({
    user: alice._id,
    eventType: 'view',
    product: camera._id,
    category: camera.category,
    dedupeKey: `spam:cam:${i}:${randomUUID()}`,
    createdAt: new Date(now - i * 60 * 60 * 1000),
  }));
  // Two distinct actors adding headphones to cart
  const genuine = [
    { user: bob._id, eventType: 'add_to_cart', product: headphones._id, category: headphones.category, dedupeKey: `gen:1:${randomUUID()}`, createdAt: new Date(now) },
    { user: carol._id, eventType: 'add_to_cart', product: headphones._id, category: headphones.category, dedupeKey: `gen:2:${randomUUID()}`, createdAt: new Date(now) },
  ];
  await UserInteraction.insertMany([...spam, ...genuine]);

  const res = await apiReq('/recommendations/trending?limit=4&days=30');
  assert.equal(res.status, 200);
  assert.equal(res.body.basis, 'trending_engagement');
  assert.equal(res.body.items[0].product.name, headphones.name);
});
