// Login and session checks must stay on the preview origin in the browser.
// Only the ShopSphere API authenticates users. Never relay preview cookies,
// caller-supplied URLs, or redirects with a password or token.
const accountApi = 'https://shopsphere-backend-roan.vercel.app/api/v1/auth';

export default async function previewAuth(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).end();

  const action = new URL(req.url, 'http://localhost').searchParams.get('action');
  if (!['register', 'login', 'me'].includes(action)) return res.status(404).end();
  const method = action === 'me' ? 'GET' : 'POST';
  if (req.method !== method) return res.status(405).end();

  const headers = { Accept: 'application/json' };
  let body;
  if (action === 'me') {
    const token = req.headers.authorization;
    if (!/^Bearer \S+$/i.test(token || '')) {
      return res.status(401).json({ message: 'Please sign in again.' });
    }
    headers.Authorization = token;
  } else {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return res.status(415).json({ message: 'Please submit the account form again.' });
    }
    const { name, email, password } = req.body || {};
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(action === 'register' ? { name, email, password } : { email, password });
  }

  try {
    const upstream = await fetch(accountApi + '/' + action, {
      method, headers, body, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    if (upstream.status >= 500) throw new Error();
    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch {
    return res.status(502).json({
      message: 'ShopSphere could not confirm this request. Please try signing in again in a moment.',
    });
  }
}
