// Vercel branch previews have a different origin from the storefront. Relay
// public product reads only, without forwarding cookies or bearer tokens.
export default async function previewCatalog(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  if (req.method !== 'GET') return res.status(405).end();

  const query = new URL(req.url, 'http://localhost').searchParams;
  const path = query.get('path');
  if (!/^\/products(?:\/[a-z0-9_-]+)?$/i.test(path)) return res.status(400).end();

  const api = process.env.VITE_API_URL || 'https://shopsphere-backend-roan.vercel.app/api/v1';
  const url = new URL(api.replace(/\/+$/, '') + path);
  for (const key of ['category', 'search', 'page', 'sort', 'limit', 'inStockOnly', 'flashOnly']) {
    if (query.has(key)) url.searchParams.set(key, query.get(key));
  }
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(9000), redirect: 'error' });
    if (!response.ok) return res.status(response.status).json({ message: 'Product unavailable.' });
    return res.status(200).json(await response.json());
  } catch {
    return res.status(502).json({ message: 'Could not load the catalog.' });
  }
}
