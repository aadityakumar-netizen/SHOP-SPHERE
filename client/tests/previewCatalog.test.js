import assert from 'node:assert/strict';
import test from 'node:test';
import previewCatalog from '../api/preview-catalog.js';

function response() {
  return {
    status(n) { this.code = n; return this; },
    end() {}, setHeader() {},
    json(data) { this.data = data; },
  };
}

test('preview handler accepts only public catalog reads and sends only the preview service identity', async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.VITE_API_URL = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, config) => {
    calls.push({ url: String(url), config });
    return { status: 200, ok: true, json: async () => ({ products: [] }) };
  });
  const req = {
    method: 'GET', headers: { authorization: 'private', cookie: 'private', 'x-vercel-oidc-token': 'fixture.oidc.token', 'x-vercel-trusted-oidc-idp-token': 'caller.supplied.token' },
    url: '/api/preview-catalog?path=/products&includeInactive=true&limit=50&flashOnly=true',
  };
  process.env.VERCEL_ENV = 'production';
  const off = response();
  await previewCatalog(req, off);
  assert.equal(off.code, 404);
  process.env.VERCEL_ENV = 'preview';
  for (const change of [{ method: 'POST' }, { url: '/?path=/orders' }, { url: '/?path=/products/../admin' }, { url: '/' }, { headers: { ...req.headers, 'sec-fetch-site': 'cross-site' } }]) {
    const blocked = response();
    await previewCatalog({ ...req, ...change }, blocked);
    assert.ok([400, 403, 405].includes(blocked.code));
  }
  assert.equal(calls.length, 0);
  const res = response();
  await previewCatalog(req, res);
  assert.equal(res.code, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1/products?limit=50&flashOnly=true');
  assert.deepEqual(calls[0].config.headers, { Accept: 'application/json', 'x-vercel-trusted-oidc-idp-token': 'fixture.oidc.token' });
  assert.equal(calls[0].config.redirect, 'error');
  assert.equal(calls[0].config.cache, 'no-store');
});
