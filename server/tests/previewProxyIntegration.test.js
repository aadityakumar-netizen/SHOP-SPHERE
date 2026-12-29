import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import previewAuth from '../../client/api/preview-auth.js';
import previewCatalog from '../../client/api/preview-catalog.js';
import previewRecommendations from '../../client/api/preview-recommendations.js';
import previewStore from '../../client/api/preview-store.js';
import { availableProducts, buildKit } from '../../client/src/utils/kit.js';

const previewApi = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
const serviceIdentity = 'integration.fixture.identity';

test('redesign preview without branch API variable: catalog, categories, priced kit, auth, recommendations and order history', async t => {
  const db = await MongoMemoryReplSet.create({
    replSet: { count: 1, args: process.platform === 'win32' ? [] :
      ['--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false'] },
  });
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await db.stop();
  });

  Object.assign(process.env, {
    NODE_ENV: 'test', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/ui-ux-redesign',
    MONGODB_URI: db.getUri('shopsphere_preview'), JWT_SECRET: randomUUID() + randomUUID(),
    RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '',
    RESEND_API_KEY: '', EMAIL_FROM: '', RECOMMENDATION_GUEST_SECRET: randomUUID(),
  });

  delete process.env.VITE_API_URL;
  const { default: app } = await import('../src/app.js');
  const { default: connectDB } = await import('../src/config/db.js');
  const { default: Product } = await import('../src/models/Product.js');
  const { default: User } = await import('../src/models/User.js');
  const { default: UserInteraction } = await import('../src/models/UserInteraction.js');
  await connectDB();
  assert.equal(mongoose.connection.name, 'shopsphere_preview');
  await Promise.all([Product.init(), User.init(), UserInteraction.init()]);
  const products = await Product.create(Array.from({ length: 15 }, (_, i) => ({
    name: i < 8 ? 'Wireless Audio Headphone Model ' + i : 'Camera Lens Model ' + i,
    category: i < 8 ? 'Audio' : 'Photography',
    description: i < 8 ? 'Wireless Bluetooth audio headphones' : 'Optical camera photography lens',
    pricePaise: 100000 + i * 1000, stock: 5, imageUrl: '/test.jpg',
  })));

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const realFetch = globalThis.fetch;
  const local = 'http://127.0.0.1:' + server.address().port;
  // Simulate Vercel accepting the service identity, then forward ONLY to the
  // temporary local Express server. Never send a request to a deployed URL.
  const requests = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers['x-vercel-trusted-oidc-idp-token'], serviceIdentity);
    assert.ok(String(url).startsWith(previewApi + '/'));
    assert.equal(options.redirect, 'error');
    const target = new URL(url);
    return realFetch(local + target.pathname + target.search, options);
  }).mock;

  async function invoke(handler, method, query, payload, token) {
    const res = {
      code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; },
      status(n) { this.code = n; return this; }, json(data) { this.data = data; return this; }, end() { return this; },
    };
    await handler({
      method, url: '/api/proxy?' + new URLSearchParams(query),
      body: payload,
      headers: {
        'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
        'x-vercel-oidc-token': serviceIdentity, ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
    }, res);
    assert.ok(res.code >= 200 && res.code < 300, 'unexpected status: ' + res.code + ' (' + (res.data?.message || '') + ')');
    return res.data;
  }

  const catalog = await invoke(previewCatalog, 'GET', { path: '/products', limit: 50 });
  assert.equal(catalog.products.length, 15);
  assert.equal(catalog.totalPages, 1);
  assert.equal(catalog.totalProducts, 15);
  const search = await invoke(previewCatalog, 'GET', {path:'/products', searchMode:'smart', search:'headphons',sort:'relevance',limit:3});
  assert.equal(search.searchEngine,'smart-v1');
  assert.equal(search.totalProducts,8);
  assert.equal(search.products.length,3);
  const nextPage = await invoke(previewCatalog, 'GET', {path:'/products', searchMode:'smart', search:'headphons',sort:'relevance',limit:3,page:2});
  assert.equal(nextPage.totalProducts,8);
  assert.ok(nextPage.products.every(p=>!search.products.some(first=>first._id===p._id)));
  assert.equal((await invoke(previewCatalog,'GET',{path:'/products',search:'\\.\\*'})).totalProducts,0);
  const kit = buildKit(availableProducts(catalog.products, []), ['Audio', 'Photography'], 500000);
  assert.equal(kit.state, 'ready');
  assert.equal(kit.items.length, 2);
  assert.ok(kit.total > 0 && kit.total <= 500000);
  assert.equal(kit.total, kit.items.reduce((sum, item) => sum + item.pricePaise, 0));
  const categories = await invoke(previewCatalog, 'GET', { path: '/products/categories' });
  assert.deepEqual(categories.categories, ['Audio', 'Photography']);

  const email = 'preview-' + randomUUID() + '@example.invalid';
  const password = 'FixturePass@12345';
  const registration = await invoke(previewAuth, 'POST', { action: 'register' }, { name: 'Test Shopper', email, password });
  const account = await User.findOne({ email });
  assert.ok(account);
  assert.equal(account.db.name, 'shopsphere_preview');
  const login = await invoke(previewAuth, 'POST', { action: 'login' }, { email, password });
  assert.equal(login.user.id, registration.user.id);
  const profile = await invoke(previewAuth, 'GET', { action: 'me' }, undefined, login.token);
  assert.equal(profile.user.email, email);

  await invoke(previewRecommendations, 'POST', { path: '/interactions' },
    { eventType: 'view', productId: String(products[0]._id) }, login.token);
  await invoke(previewRecommendations, 'POST', { path: '/interactions' },
    { eventType: 'add_to_cart', productId: String(products[1]._id) }, login.token);
  assert.equal(await UserInteraction.countDocuments({ user: account._id }), 2);
  const recommendations = await invoke(previewRecommendations, 'GET', { path: '/personalized', limit: 4 }, undefined, login.token);
  assert.equal(recommendations.personalized, true);
  assert.ok(recommendations.items.length > 0);
  assert.equal(recommendations.items[0].product.category, 'Audio');

  await invoke(previewStore, 'POST', { path: '/orders/validate-cart' },
    { items: kit.items.map(item => ({ productId: item._id, quantity: 1 })) });
  await invoke(previewStore, 'GET', { path: '/orders/my' }, undefined, login.token);
  const saved = await invoke(previewStore, 'POST', { path: '/kits' }, {
    name:'Preview community kit', budgetPaise:500000, productIds:kit.items.map(item=>item._id), isPublic:true,
  }, login.token);
  assert.equal((await invoke(previewStore, 'GET', {path:'/kits/public',page:'1'})).kits[0].id,saved.kit.id);
  assert.equal((await invoke(previewStore, 'GET', {path:'/kits/public/' + saved.kit.id})).kit.name,'Preview community kit');
  assert.equal((await invoke(previewStore, 'GET', {path:'/kits/mine/' + saved.kit.id},undefined,login.token)).kit.id,saved.kit.id);
  await invoke(previewStore,'DELETE',{path:'/kits/mine/' + saved.kit.id},undefined,login.token);
  const wishPath = '/wishlist/' + products[0]._id;
  assert.deepEqual((await invoke(previewStore, 'GET', {path:'/wishlist'}, undefined, login.token)).items, []);
  assert.equal((await invoke(previewStore, 'PUT', {path:wishPath}, undefined, login.token)).items[0].productId, String(products[0]._id));
  assert.deepEqual((await invoke(previewStore, 'DELETE', {path:wishPath}, undefined, login.token)).items, []);
  assert.equal(requests.callCount(), 21);
});
