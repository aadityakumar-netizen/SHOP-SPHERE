// Vercel branch previews have a different origin from the backend API.
// Relay recommendation API requests same-origin with a strict route allowlist,
// never relaying preview cookies, caller-supplied URLs, or redirects.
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

  const apiBase = (
    process.env.VITE_API_URL || 'https://shopsphere-backend-roan.vercel.app/api/v1'
  ).replace(/\/+$/, '');
  const targetUrl = new URL(`${apiBase}/recommendations${subPath}`);

  if (req.method === 'GET') {
    for (const key of ALLOWED_QUERY_KEYS) {
      if (query.has(key)) targetUrl.searchParams.set(key, query.get(key));
    }
  }

  const headers = { Accept: 'application/json' };
  const authHeader = req.headers.authorization;
  const guestHeader = req.headers['x-guest-session'];

  // Never relay cookies; relay only explicit Bearer or signed guest token.
  // Authenticated requests never forward a guest token alongside Bearer.
  if (authHeader && /^Bearer \S+$/i.test(authHeader)) {
    headers.Authorization = authHeader;
  } else if (guestHeader && typeof guestHeader === 'string' && guestHeader.length < 512) {
    headers['X-Guest-Session'] = guestHeader;
  }

  let body;
  if (isInteractionPost || isPrefsPatch) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(req.body || {});
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch {
    return res.status(502).json({
      success: false,
      message: 'Recommendations are temporarily unavailable.',
    });
  }
}
