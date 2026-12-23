import assert from 'node:assert/strict';
import test from 'node:test';
import previewAuth from '../api/preview-auth.js';

const previewApi = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
const accountApi = previewApi + '/auth/';
const oidc = 'fixture.oidc.token';
const credentials = { email: 'test@example.com', password: 'local-fixture' };

function setup(t) {
  const original = { ...process.env };
  process.env.VERCEL_ENV = 'preview';
  process.env.VITE_API_URL = previewApi;
  t.after(() => {
    process.env = original;
  });
  return t.mock.method(globalThis, 'fetch', async () => ({
    status: 200,
    json: async () => ({ success: true }),
  })).mock;
}

async function call(action, method, headers = {}) {
  const res = {
    setHeader(key, value) { this[key] = value; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; },
    end() {},
  };
  await previewAuth({
    url: '/api/preview-auth?action=' + action,
    method,
    headers: {
      cookie: 'preview-only',
      'x-vercel-oidc-token': oidc,
      'x-vercel-trusted-oidc-idp-token': 'untrusted.caller.token',
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: { ...credentials, name: 'Example', role: 'admin' },
  }, res);
  assert.equal(res['Cache-Control'], 'private, no-store');
  return res;
}

test('login and registration post only allowed fields to the isolated preview store', async t => {
  const upstream = setup(t);
  for (const action of ['login', 'register']) {
    const res = await call(action, 'POST', { authorization: 'Bearer old' });
    assert.equal(res.code, 200);
    const [url, options] = upstream.calls.at(-1).arguments;
    assert.equal(String(url), accountApi + action);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(options.headers, { Accept: 'application/json', 'x-vercel-trusted-oidc-idp-token': oidc, 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(options.body), action === 'register'
      ? { name: 'Example', ...credentials } : credentials);
  }
});

test('session refresh sends the bearer token without cookies or password', async t => {
  const upstream = setup(t);
  assert.equal((await call('me', 'GET')).code, 401);
  assert.equal((await call('me', 'GET', { authorization: 'Bearer fixture' })).code, 200);
  assert.equal(upstream.callCount(), 1);
  const [url, options] = upstream.calls[0].arguments;
  assert.equal(String(url), accountApi + 'me');
  assert.equal(options.method, 'GET');
  assert.deepEqual(options.headers, { Accept: 'application/json', 'x-vercel-trusted-oidc-idp-token': oidc, Authorization: 'Bearer fixture' });
  assert.equal(options.body, undefined);
});

test('preview auth refuses cross-site requests, other paths and non-preview traffic', async t => {
  const upstream = setup(t);
  assert.equal((await call('login', 'POST', { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await call('login', 'POST', { 'content-type': 'text/plain' })).code, 415);
  assert.equal((await call('../orders', 'POST')).code, 404);
  assert.equal((await call('register', 'GET')).code, 405);
  process.env.VERCEL_ENV = 'production';
  assert.equal((await call('login', 'POST')).code, 404);
  assert.equal(upstream.callCount(), 0);
});

test('store errors reach the form and transport errors disclose no request data', async t => {
  const upstream = setup(t);
  upstream.mockImplementationOnce(async () => ({
    status: 409, json: async () => ({ message: 'Account already exists' }),
  }));
  const response = await call('register', 'POST');
  assert.equal(response.code, 409);
  assert.equal(response.data.message, 'Account already exists');
  upstream.mockImplementationOnce(async () => { throw new Error(credentials.password); });
  const unavailable = await call('login', 'POST');
  assert.equal(unavailable.code, 502);
  assert.ok(!unavailable.data.message.includes(credentials.password));
});
