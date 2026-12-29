import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';

test('custom kits: owner access, public publishing, exact items, privacy, validation, unpublishing and deletion', async t => {
  const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', args: process.platform === 'win32' ? [] : ['--nounixsocket', '--setParameter', 'diagnosticDataCollectionEnabled=false'] } });
  let server;
  t.after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await db.stop(); });
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: db.getUri('kits_fixture'), JWT_SECRET: randomUUID(),
    VERCEL: '', VERCEL_ENV: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RESEND_API_KEY: '' });
  const { default: app } = await import('../src/app.js');
  const { default: Kit } = await import('../src/models/Kit.js');
  const { default: Product } = await import('../src/models/Product.js');
  const { default: User } = await import('../src/models/User.js');
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Kit.init(), Product.init(), User.init()]);
  const owner = await User.create({ name: 'Kit Owner', email: 'owner@example.invalid', passwordHash: 'fixture' });
  const other = await User.create({ name: 'Other Shopper', email: 'other@example.invalid', passwordHash: 'fixture' });
  const token = owner.generateAuthToken(), otherToken = other.generateAuthToken();
  const createProduct = name => Product.create({ name, description: 'Fixture product', category: 'Electronics', pricePaise: 100000, imageUrl: '/test.jpg', stock: 1 });
  const keyboard = await createProduct('Keyboard'), mouse = await createProduct('Mouse');
  server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  async function call(path, method='GET', body, auth) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/kits' + path, {
      method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: 'Bearer ' + auth } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, cache:response.headers.get('cache-control'), ...await response.json() };
  }
  const body = { name: 'Desk setup', description: 'Two products from the same category', budgetPaise: 500000, productIds: [keyboard.id, mouse.id] };
  assert.equal((await call('', 'POST', body)).status, 401);
  for (const invalid of [
    { ...body, owner: other.id }, { ...body, productIds: [keyboard.id, keyboard.id.toUpperCase()] },
    { ...body, productIds: [keyboard.id, new mongoose.Types.ObjectId().toString()] }, { ...body, budgetPaise: 1.5 },
    { ...body, name: ' ' }, { ...body, isPublic: 'true' },
  ]) assert.equal((await call('', 'POST', invalid, token)).status, 400);
  const saved = await call('', 'POST', body, token);
  assert.equal(saved.status, 201); assert.equal(saved.kit.isPublic, false);
  const id = saved.kit.id;
  assert.deepEqual(saved.kit.items, [{ productId: keyboard.id, name: 'Keyboard' }, { productId: mouse.id, name: 'Mouse' }]);
  assert.equal((await call('/public/' + id)).status, 404);
  assert.deepEqual((await call('/public')).kits, []);
  assert.equal((await call('/mine')).status, 401);
  assert.equal((await call('/mine', 'GET', undefined, token)).kits.length, 1);
  assert.deepEqual((await call('/mine', 'GET', undefined, otherToken)).kits, []);
  assert.equal((await call('/mine/' + id, 'GET', undefined, otherToken)).status, 404);
  assert.equal((await call('/mine/' + id, 'PATCH', { ...body, isPublic: true }, otherToken)).status, 404);
  assert.equal((await call('/mine/' + id, 'DELETE', undefined, otherToken)).status, 404);
  assert.equal((await call('/mine/invalid', 'GET', undefined, token)).status, 400);
  assert.equal((await call('/public?page=1.5')).status, 400);
  const published = await call('/mine/' + id, 'PATCH', { ...body, isPublic: true }, token);
  assert.equal(published.status, 200);
  const shared = await call('/public/' + id);
  assert.equal(shared.status, 200); assert.equal(shared.cache, 'private, no-store');
  assert.equal(shared.kit.isPublic, true);
  assert.deepEqual(Object.keys(shared.kit).sort(), ['budgetPaise','createdAt','description','id','isPublic','items','name','updatedAt'].sort());
  assert.ok(!JSON.stringify(shared).includes(owner.email)); assert.ok(!JSON.stringify(shared).includes(owner.id));
  assert.equal((await call('/public')).kits[0].id, id);
  // Copy creates an independent private kit even from a published template.
  const clone = await call('', 'POST', body, otherToken);
  assert.equal(clone.status, 201); assert.notEqual(clone.kit.id, id); assert.equal(clone.kit.isPublic, false);
  await Product.updateOne({ _id: mouse.id }, { $set: { isActive: false } });
  assert.equal((await call('', 'POST', body, token)).status, 400);
  // Old unavailable item can be retained or removed by its owner; a draft is not a checkout.
  assert.equal((await call('/mine/' + id, 'PATCH', { ...body, name: 'Edited', isPublic: false }, token)).status, 200);
  assert.equal((await call('/public/' + id)).status, 404);
  assert.equal((await call('/public')).kits.length, 0);
  assert.equal((await call('/mine/' + id, 'PATCH', { ...body, productIds: [keyboard.id] }, token)).status, 200);
  assert.equal((await call('/mine/' + id, 'DELETE', undefined, token)).status, 200);
  assert.equal((await call('/mine/' + id, 'GET', undefined, token)).status, 404);
  assert.equal((await call('/mine/' + clone.kit.id, 'GET', undefined, otherToken)).status, 200);
});
