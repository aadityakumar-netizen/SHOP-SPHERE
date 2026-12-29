// Other existing storefront APIs also need the protected preview transport.
// The backend still enforces its normal JWT, ownership, admin, and payment checks.
import { previewBackend, fetchPreviewJson, previewFailure } from '../lib/previewBackend.js';

const ROUTES = [
  { method: 'GET', path: /^\/wishlist$/ },
  { method: 'PUT', path: /^\/wishlist\/[a-f0-9]{24}$/i },
  { method: 'DELETE', path: /^\/wishlist\/[a-f0-9]{24}$/i },
  { method: 'GET', path: /^\/kits\/public$/, public: true, query: ['page'] },
  { method: 'GET', path: /^\/kits\/public\/[a-f0-9]{24}$/i, public: true },
  { method: 'GET', path: /^\/kits\/mine$/, query: ['page'] },
  { method: 'GET', path: /^\/kits\/mine\/[a-f0-9]{24}$/i },
  { method: 'POST', path: /^\/kits$/ },
  { method: 'PATCH', path: /^\/kits\/mine\/[a-f0-9]{24}$/i },
  { method: 'DELETE', path: /^\/kits\/mine\/[a-f0-9]{24}$/i },
  { method: 'GET', path: /^\/health$/, public: true },
  { method: 'POST', path: /^\/orders\/validate-cart$/, public: true },
  { method: 'POST', path: /^\/orders$/, idempotency: true },
  { method: 'GET', path: /^\/orders\/(?:my|[a-f0-9]{24})$/i },
  { method: 'PATCH', path: /^\/orders\/[a-f0-9]{24}\/cancel$/i },
  { method: 'GET', path: /^\/admin\/stats$/ },
  { method: 'GET', path: /^\/admin\/monitoring$/ },
  { method: 'GET', path: /^\/admin\/background-jobs$/ },
  { method: 'GET', path: /^\/admin\/orders$/, query: ['orderStatus', 'paymentStatus', 'page', 'limit'] },
  { method: 'PATCH', path: /^\/admin\/orders\/[a-f0-9]{24}\/status$/i },
  { method: 'GET', path: /^\/products$/, adminCatalog: true, query: ['category', 'search', 'page', 'sort', 'limit', 'inStockOnly'] },
  { method: 'POST', path: /^\/products$/ },
  { method: 'PATCH', path: /^\/products\/[a-f0-9]{24}$/i },
  { method: 'DELETE', path: /^\/products\/[a-f0-9]{24}$/i },
  { method: 'POST', path: /^\/payments\/(?:create-order|verify|log-failure|demo\/complete)$/ },
];

export default async function previewStore(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const site = req.headers?.['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).end();

  const query = new URL(req.url, 'http://localhost').searchParams;
  const path = query.get('path');
  const route = typeof path === 'string' && ROUTES.find(rule =>
    req.method === rule.method && rule.path.test(path));
  if (!route) return res.status(404).json({ success: false, message: 'Unsupported preview storefront endpoint.' });

  const requestHeaders = {};
  if (!route.public) {
    const bearer = req.headers?.authorization;
    if (typeof bearer !== 'string' || !/^Bearer \S+$/i.test(bearer)) {
      return res.status(401).json({ success: false, message: 'Please sign in again.' });
    }
    requestHeaders.Authorization = bearer;
  }

  if (route.idempotency) {
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || !key || key.length > 128 || /\s/.test(key)) {
      return res.status(400).json({ success: false, message: 'A valid checkout idempotency key is required.' });
    }
    requestHeaders['Idempotency-Key'] = key;
  }

  let body;
  if (['POST', 'PATCH'].includes(req.method)) {
    if (req.body !== undefined && req.body !== null &&
        !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return res.status(415).json({ success: false, message: 'Please submit JSON data.' });
    }
    body = JSON.stringify(req.body ?? {});
    requestHeaders['Content-Type'] = 'application/json';
  }

  try {
    const { url, headers } = previewBackend(req, path);
    const upstreamHeaders = { ...headers, ...requestHeaders };
    for (const key of route.query || []) {
      if (query.has(key)) url.searchParams.set(key, query.get(key));
    }
    if (route.adminCatalog) {
      // The existing general catalogue controller accepts includeInactive;
      // do not expose that option to guests or ordinary authenticated users.
      const account = await fetchPreviewJson(new URL(url.origin + '/api/v1/auth/me'), {
        headers: upstreamHeaders, timeout: 5000,
      });
      if (account.status !== 200) return res.status(account.status).json(account.data);
      if (account.data?.user?.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Administrator privileges required.' });
      }
      if (query.get('includeInactive') === 'true') url.searchParams.set('includeInactive', 'true');
    }

    const { status, data } = await fetchPreviewJson(url, {
      method: req.method, headers: upstreamHeaders, body, timeout: route.adminCatalog ? 8000 : 12000,
    });
    return res.status(status).json(data);
  } catch (error) {
    return previewFailure(res, error, 'The preview storefront is temporarily unavailable.');
  }
}
