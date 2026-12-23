import assert from 'node:assert/strict';
import { test } from 'node:test';
import previewRecommendations from '../api/preview-recommendations.js';

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    end() { return this; },
  };
}

test('returns 404 outside preview environment', async () => {
  const prev = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'production';
  try {
    const res = makeRes();
    await previewRecommendations({ method: 'GET', url: '/api/preview-recommendations?path=/trending', headers: {} }, res);
    assert.equal(res.statusCode, 404);
  } finally {
    process.env.VERCEL_ENV = prev;
  }
});

test('rejects cross-site requests and disallowed routes', async () => {
  const prev = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'preview';
  try {
    const crossSite = makeRes();
    await previewRecommendations(
      { method: 'GET', url: '/api/preview-recommendations?path=/trending', headers: { 'sec-fetch-site': 'cross-site' } },
      crossSite
    );
    assert.equal(crossSite.statusCode, 403);

    const badPath = makeRes();
    await previewRecommendations(
      { method: 'GET', url: '/api/preview-recommendations?path=/../admin/orders', headers: { 'sec-fetch-site': 'same-origin' } },
      badPath
    );
    assert.equal(badPath.statusCode, 400);
  } finally {
    process.env.VERCEL_ENV = prev;
  }
});

test('relays Bearer without guest header or cookies and sets private no-store cache header', async () => {
  const prevEnv = { ...process.env };
  const prevFetch = globalThis.fetch;
  process.env.VERCEL_ENV = 'preview';
  process.env.VITE_API_URL = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';
  let capturedHeaders, capturedUrl;
  globalThis.fetch = async (url, init) => {
    capturedHeaders = init.headers;
    capturedUrl = String(url);
    return {
      status: 200,
      async json() { return { success: true, items: [] }; },
    };
  };
  try {
    const res = makeRes();
    await previewRecommendations(
      {
        method: 'GET',
        url: '/api/preview-recommendations?path=/personalized&limit=4',
        headers: {
          'sec-fetch-site': 'same-origin',
          authorization: 'Bearer user-jwt-token',
          'x-guest-session': 'v1.guest.sig',
          cookie: 'session=should-not-forward',
          'x-vercel-oidc-token': 'fixture.oidc.token',
          'x-vercel-trusted-oidc-idp-token': 'caller.supplied.token',
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['cache-control'], 'private, no-store');
    assert.equal(capturedUrl, 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1/recommendations/personalized?limit=4');
    assert.equal(capturedHeaders['x-vercel-trusted-oidc-idp-token'], 'fixture.oidc.token');
    assert.equal(capturedHeaders.Authorization, 'Bearer user-jwt-token');
    assert.equal(capturedHeaders['X-Guest-Session'], undefined);
    assert.equal(capturedHeaders.Cookie, undefined);
  } finally {
    process.env = prevEnv;
    globalThis.fetch = prevFetch;
  }
});
