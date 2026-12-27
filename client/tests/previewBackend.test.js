import assert from 'node:assert/strict';
import test from 'node:test';
import previewAuth from '../api/preview-auth.js';
import previewCatalog from '../api/preview-catalog.js';
import previewRecommendations from '../api/preview-recommendations.js';
import previewStore from '../api/preview-store.js';

const previewApi = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
const oidc = 'runtime.fixture.token';
const outboundIdentityHeader = 'x-vercel-trusted-oidc-idp-token';
const routes = [
  [previewAuth, 'POST', 'action=login', '/auth/login'],
  [previewCatalog, 'GET', 'path=/products&limit=3', '/products?limit=3'],
  [previewRecommendations, 'GET', 'path=/trending&limit=4', '/recommendations/trending?limit=4'],
  [previewStore, 'GET', 'path=/health', '/health'],
];

function setup(t) {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.VERCEL_ENV = 'preview';
  delete process.env.VERCEL_GIT_COMMIT_REF;
  process.env.VITE_API_URL = previewApi;
  return t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true }));
}

async function call(route, overrides = {}) {
  const [handler, method, query] = route;
  const res = {
    code: 200, headers: {},
    status(n) { this.code = n; return this; },
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    json(data) { this.data = data; return this; },
    end() { return this; },
  };
  await handler({
    url: '/api/proxy?' + query,
    method,
    headers: {
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      'x-vercel-oidc-token': oidc,
      'x-vercel-trusted-oidc-idp-token': 'caller.supplied.token',
      cookie: 'private-cookie',
      ...overrides,
    },
    body: { email: 'fixture@example.invalid', password: 'test-fixture', eventType: 'view' },
  }, res);
  return res;
}

test('all four preview proxies send runtime OIDC to the exact isolated backend only', async t => {
  const fetchMock = setup(t);
  process.env.VITE_API_URL = previewApi + '/';
  for (const route of routes) {
    const res = await call(route);
    assert.equal(res.code, 200);
    assert.equal(res.headers['cache-control'], 'private, no-store');
    const [url, options] = fetchMock.mock.calls.at(-1).arguments;
    assert.equal(String(url), previewApi + route[3]);
    assert.equal(options.headers[outboundIdentityHeader], oidc);
    assert.equal(options.headers['x-vercel-oidc-token'], undefined);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.ok(!JSON.stringify(res.data).includes(oidc));
  }
  assert.equal(fetchMock.mock.callCount(), 4);
});

test('all four proxies fail closed on missing, production, wrong-origin or malformed API configuration', async t => {
  const fetchMock = setup(t);
  for (const bad of [undefined, '', 'https://shopsphere-backend-roan.vercel.app/api/v1',
    'https://example.invalid/api/v1', 'http://' + previewApi.slice(8),
    previewApi + '?x=1', previewApi + '/other', previewApi.replace('.vercel.app', '.vercel.app.evil.invalid'),
    previewApi.replace('https://', 'https://user@')]) {
    if (bad === undefined) delete process.env.VITE_API_URL;
    else process.env.VITE_API_URL = bad;
    for (const route of routes) assert.equal((await call(route)).code, 503);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('all four proxies reject missing/malformed runtime identity even with caller-supplied trusted header', async t => {
  const fetchMock = setup(t);
  // Even a build-time OIDC value must not replace the invocation identity.
  process.env.VERCEL_OIDC_TOKEN = 'stale.build.token';
  for (const identity of [undefined, '', 'not-a-jwt', 'a.b.c,d.e.f', ['a.b.c']]) {
    for (const route of routes) {
      const res = await call(route, { 'x-vercel-oidc-token': identity });
      assert.equal(res.code, 503);
      assert.ok(!JSON.stringify(res.data).includes('caller.supplied.token'));
    }
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('all four proxies are disabled in production', async t => {
  const fetchMock = setup(t);
  process.env.VERCEL_ENV = 'production';
  for (const route of routes) assert.equal((await call(route)).code, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('all proxies treat a protection challenge or non-JSON response as an upstream failure', async t => {
  const fetchMock = setup(t);
  for (const route of routes) {
    fetchMock.mock.mockImplementationOnce(async () =>
      new Response('<html>Authentication Required</html>', {
        status: 401, headers: { 'Content-Type': 'text/html' },
      }));
    const res = await call(route);
    assert.equal(res.code, 502);
    assert.ok(!JSON.stringify(res.data).includes('Authentication Required'));
  }
});

test('application JSON authentication errors still reach account and recommendation clients', async t => {
  const fetchMock = setup(t);
  for (const route of [routes[0], routes[2]]) {
    fetchMock.mock.mockImplementationOnce(async () => Response.json({ message: 'Please sign in.' }, { status: 401 }));
    const res = await call(route);
    assert.equal(res.code, 401);
    assert.equal(res.data.message, 'Please sign in.');
  }
});

test('recommendation guest creation, tracking, reads and privacy operations use separate identity and guest or bearer credentials', async t => {
  const fetchMock = setup(t);
  for (const [method, path, auth] of [
    ['POST', '/guest-session', {}],
    ['POST', '/interactions', { 'x-guest-session': 'guest.fixture.token' }],
    ['GET', '/recently-viewed', { 'x-guest-session': 'guest.fixture.token' }],
    ['GET', '/similar/abc123', {}],
    ['GET', '/frequently-bought-together/product-1', {}],
    ['DELETE', '/history', { 'x-guest-session': 'guest.fixture.token' }],
    ['GET', '/preferences', { authorization: 'Bearer user-token' }],
    ['PATCH', '/preferences', { authorization: 'Bearer user-token' }],
  ]) {
    const route = [previewRecommendations, method, 'path=' + path];
    const res = await call(route, auth);
    assert.equal(res.code, 200);
    const [url, options] = fetchMock.mock.calls.at(-1).arguments;
    assert.equal(String(url), previewApi + '/recommendations' + path);
    assert.equal(options.method, method);
    assert.equal(options.headers[outboundIdentityHeader], oidc);
    assert.equal(options.headers['X-Guest-Session'], auth['x-guest-session']);
    assert.equal(options.headers.Authorization, auth.authorization);
  }
});

test('redesign preview uses its explicit isolated backend even without inherited branch configuration', async t => {
  const fetchMock = setup(t);
  process.env.VERCEL_GIT_COMMIT_REF = 'feat/ui-ux-redesign';
  for (const inherited of [undefined, '', 'https://shopsphere-backend-roan.vercel.app/api/v1',
    'https://example.invalid/api/v1', previewApi]) {
    if (inherited === undefined) delete process.env.VITE_API_URL;
    else process.env.VITE_API_URL = inherited;
    for (const route of routes) {
      const res = await call(route);
      assert.equal(res.code, 200);
      const [url, options] = fetchMock.mock.calls.at(-1).arguments;
      assert.equal(String(url), previewApi + route[3]);
      assert.equal(options.headers[outboundIdentityHeader], oidc);
      assert.equal(options.redirect, 'error');
    }
  }
  assert.equal(fetchMock.mock.callCount(), 20);
});

test('redesign branch identity cannot be supplied by caller or bypass runtime identity/environment', async t => {
  const fetchMock = setup(t);
  delete process.env.VITE_API_URL;
  for (const branch of [undefined, 'feat/personalized-recommendations', 'feat/flash-sale', 'feat/ui-ux-redesign-copy']) {
    if (branch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
    else process.env.VERCEL_GIT_COMMIT_REF = branch;
    for (const route of routes) {
      assert.equal((await call(route, {'x-vercel-git-commit-ref': 'feat/ui-ux-redesign'})).code, 503);
    }
  }
  process.env.VERCEL_GIT_COMMIT_REF = 'feat/ui-ux-redesign';
  for (const route of routes) {
    assert.equal((await call(route, {'x-vercel-oidc-token': undefined})).code, 503);
  }
  process.env.VERCEL_ENV = 'production';
  for (const route of routes) assert.equal((await call(route)).code, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});
