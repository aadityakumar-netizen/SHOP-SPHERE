import assert from 'node:assert/strict';
import test from 'node:test';
import previewStore from '../api/preview-store.js';
import { routePreviewApiRequest } from '../src/utils/previewApiRequest.js';

const previewApi = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
const oidc = 'runtime.fixture.token';
const productId = 'a'.repeat(24);
const orderId = 'b'.repeat(24);

function setup(t) {
  const before = { ...process.env };
  t.after(() => { process.env = before; });
  Object.assign(process.env, { VERCEL_ENV: 'preview', VITE_API_URL: previewApi });
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true })).mock;
}

async function call(method, path, headers = {}, body, params = {}) {
  const query = new URLSearchParams({ ...params, path });
  const req = {
    method, url: '/api/preview-store?' + query,
    headers: {
      'sec-fetch-site': 'same-origin', 'x-vercel-oidc-token': oidc,
      'x-vercel-trusted-oidc-idp-token': 'spoofed.caller.token',
      'content-type': 'application/json', authorization: 'Bearer fixture',
      cookie: 'do-not-forward', 'x-forwarded-for': 'do-not-forward', ...headers,
    },
    body,
  };
  const res = {
    code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.code = n; return this; },
    end() { return this; }, json(data) { this.data = data; return this; },
  };
  await previewStore(req, res);
  return res;
}

test('browser preview routing overwrites a wrong or production base and blocks arbitrary URLs', () => {
  const wrong = 'https://shopsphere-backend-roan.vercel.app/api/v1';
  for (const url of ['/health', '/orders/my', '/payments/verify', '/products']) {
    const r = routePreviewApiRequest({ url, baseURL: wrong, params: { limit: 2, path: '/admin' } });
    assert.equal(r.baseURL, '/');
    assert.equal(r.url, '/api/preview-store');
    assert.deepEqual(r.params, { limit: 2, path: url });
  }
  assert.equal(routePreviewApiRequest({ url: '/api/preview-auth', baseURL: wrong }).url, '/api/preview-auth');
  assert.equal(routePreviewApiRequest({ url: '/api/preview-auth', baseURL: wrong }).baseURL, '/');
  for (const url of ['https://evil.invalid', '//evil.invalid', '/x/../health', '/health?path=/admin']) {
    assert.throws(() => routePreviewApiRequest({ url }), /Unsupported preview/);
  }
});

test('existing storefront endpoints reach only the preview with the managed OIDC and correct application authorization', async t => {
  const upstream = setup(t);
  for (const [method, path, isPublic] of [
    ['GET', '/wishlist'], ['PUT', '/wishlist/' + productId], ['DELETE', '/wishlist/' + productId],
    ['GET', '/health', true], ['POST', '/orders/validate-cart', true],
    ['POST', '/orders'], ['GET', '/orders/my'], ['GET', '/orders/' + orderId],
    ['PATCH', '/orders/' + orderId + '/cancel'],
    ['GET', '/admin/monitoring'], ['GET', '/admin/stats'], ['GET', '/admin/orders'],
    ['PATCH', '/admin/orders/' + orderId + '/status'],
    ['POST', '/products'], ['PATCH', '/products/' + productId], ['DELETE', '/products/' + productId],
    ['POST', '/payments/create-order'], ['POST', '/payments/verify'],
    ['POST', '/payments/log-failure'], ['POST', '/payments/demo/complete'],
  ]) {
    const r = await call(method, path, { 'idempotency-key': 'test-checkout-key' }, { fixture: true });
    assert.equal(r.code, 200);
    assert.equal(r.headers['Cache-Control'], 'private, no-store');
    const [url, opts] = upstream.calls.at(-1).arguments;
    assert.equal(String(url), previewApi + path);
    assert.equal(opts.method, method);
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers['x-vercel-trusted-oidc-idp-token'], oidc);
    assert.equal(opts.headers.Authorization, isPublic ? undefined : 'Bearer fixture');
    assert.equal(opts.headers.Cookie, undefined);
    assert.equal(opts.headers['x-forwarded-for'], undefined);
    assert.equal(opts.headers['Idempotency-Key'], path === '/orders' ? 'test-checkout-key' : undefined);
    assert.equal(opts.body, ['POST', 'PATCH'].includes(method) ? '{"fixture":true}' : undefined);
  }
});

test('store proxy blocks production, external configuration, missing runtime OIDC, cross-site and non-allowlisted requests', async t => {
  const upstream = setup(t);
  for (const path of ['/admin/monitoring', '/payments/webhook', '/orders/' + orderId + '/retry-confirmation-email',
    '/auth/register', '/products/../admin/stats', 'https://evil.invalid', '/recommendations/history']) {
    assert.equal((await call('POST', path)).code, 404);
  }
  assert.equal((await call('GET', '/health', { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await call('GET', '/orders/my', { authorization: undefined })).code, 401);
  assert.equal((await call('GET', '/admin/monitoring', { authorization: undefined })).code, 401);
  assert.equal((await call('POST', '/orders')).code, 400);
  assert.equal((await call('POST', '/orders/validate-cart', { 'content-type': 'text/plain' }, 'x')).code, 415);
  assert.equal((await call('GET', '/health', { 'x-vercel-oidc-token': undefined })).code, 503);
  for (const url of ['', 'https://shopsphere-backend-roan.vercel.app/api/v1', 'https://example.invalid/api/v1']) {
    process.env.VITE_API_URL = url;
    assert.equal((await call('GET', '/health')).code, 503);
  }
  process.env.VITE_API_URL = previewApi;
  process.env.VERCEL_ENV = 'production';
  assert.equal((await call('GET', '/health')).code, 404);
  assert.equal(upstream.callCount(), 0);
});

test('inactive catalogue is admin-only, and unapproved query parameters are never forwarded', async t => {
  const upstream = setup(t);
  upstream.mockImplementationOnce(async () => Response.json({ user: { role: 'customer' } }));
  assert.equal((await call('GET', '/products', {}, undefined, { includeInactive: 'true' })).code, 403);
  assert.equal(upstream.callCount(), 1);
  upstream.mockImplementationOnce(async () => Response.json({ user: { role: 'admin' } }));
  const r = await call('GET', '/products', {}, undefined, { includeInactive: 'true', limit: '5', evil: '1' });
  assert.equal(r.code, 200);
  assert.equal(String(upstream.calls.at(-1).arguments[0]), previewApi + '/products?limit=5&includeInactive=true');
});
