// Vercel branch previews have a different origin from the storefront. Relay
// public product reads only, without forwarding cookies or bearer tokens.
import { previewBackend, fetchPreviewJson, previewFailure } from '../lib/previewBackend.js';

export default async function previewCatalog(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const site = req.headers?.['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).end();
  if (req.method !== 'GET') return res.status(405).end();

  const query = new URL(req.url, 'http://localhost').searchParams;
  const path = query.get('path');
  if (typeof path !== 'string' || !/^\/products(?:\/[a-z0-9_-]+)?$/i.test(path)) return res.status(400).end();
  try {
    const { url, headers } = previewBackend(req, path);
    for (const key of ['category', 'search', 'page', 'sort', 'limit', 'inStockOnly', 'flashOnly', 'searchMode']) {
      if (query.has(key)) url.searchParams.set(key, query.get(key));
    }
    const { status, data } = await fetchPreviewJson(url, { headers, timeout: 9000 });
    if (status >= 400) return res.status(status).json({ message: 'Product unavailable.' });
    return res.status(status).json(data);
  } catch (error) {
    return previewFailure(res, error, 'Could not load the catalog.');
  }
}
