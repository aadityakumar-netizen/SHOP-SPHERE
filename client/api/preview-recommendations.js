// Vercel branch previews have a different origin from the backend API.
// Relay recommendation API requests same-origin with a strict route allowlist,
// never relaying preview cookies, caller-supplied URLs, or redirects.
import { previewBackend, fetchPreviewJson, previewFailure } from '../lib/previewBackend.js';

const ALLOWED_PUBLIC_GET = /^\/(trending|similar\/[a-z0-9_-]+|frequently-bought-together\/[a-z0-9_-]+)$/i;
const ALLOWED_ACTOR_GET = /^\/(personalized|recently-viewed|preferences)$/i;
const ALLOWED_QUERY_KEYS = ['limit', 'days', 'exclude', 'context'];

export default async function previewRecommendations(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();

  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).end();

  const parsed = new URL(req.url, 'http://localhost');
  const query = parsed.searchParams;
  const subPath = query.get('path') || '';

  const isGuestSessionPost = req.method === 'POST' && subPath === '/guest-session';
  const isInteractionPost = req.method === 'POST' && subPath === '/interactions';
  const isHistoryDelete = req.method === 'DELETE' && subPath === '/history';
  const isPrefsPatch = req.method === 'PATCH' && subPath === '/preferences';
  const isPublicGet = req.method === 'GET' && ALLOWED_PUBLIC_GET.test(subPath);
  const isActorGet = req.method === 'GET' && ALLOWED_ACTOR_GET.test(subPath);

  if (
    !isGuestSessionPost &&
    !isInteractionPost &&
    !isHistoryDelete &&
    !isPrefsPatch &&
    !isPublicGet &&
    !isActorGet
  ) {
    return res.status(400).json({ success: false, message: 'Unsupported recommendation endpoint.' });
  }

  const requestHeaders = {};
  const authHeader = req.headers.authorization;
  const guestHeader = req.headers['x-guest-session'];

  // Never relay cookies; relay only explicit Bearer or signed guest token.
  // Authenticated requests never forward a guest token alongside Bearer.
  if (authHeader && /^Bearer \S+$/i.test(authHeader)) {
    requestHeaders.Authorization = authHeader;
  } else if (guestHeader && typeof guestHeader === 'string' && guestHeader.length < 512) {
    requestHeaders['X-Guest-Session'] = guestHeader;
  }

  let body;
  if (isInteractionPost || isPrefsPatch) {
    requestHeaders['Content-Type'] = 'application/json';
    body = JSON.stringify(req.body || {});
  }

  try {
    const { url, headers } = previewBackend(req, '/recommendations' + subPath);
    if (req.method === 'GET') {
      for (const key of ALLOWED_QUERY_KEYS) {
        if (query.has(key)) url.searchParams.set(key, query.get(key));
      }
    }
    const { status, data } = await fetchPreviewJson(url, {
      method: req.method, headers: { ...headers, ...requestHeaders }, body, timeout: 10000,
    });
    return res.status(status).json(data);
  } catch (error) {
    return previewFailure(res, error, 'Recommendations are temporarily unavailable.');
  }
}
