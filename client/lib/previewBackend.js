// Server-only shared transport for the isolated recommendation preview.
// The branch alias is stable between preview redeployments. Never fall back
// to the production backend, even when a preview environment variable is missing.
const PREVIEW_API = 'https://shopsphere-backend-git-fe-a9dda7-adityahorizon04-2959s-projects.vercel.app/api/v1';

export class PreviewBackendConfigurationError extends Error {}

// Only call after validating the route/method at the proxy boundary.
export function previewBackend(req, path) {
  const configured = process.env.VITE_API_URL?.trim().replace(/\/+$/, '');
  if (process.env.VERCEL_ENV !== 'preview' || configured !== PREVIEW_API) {
    throw new PreviewBackendConfigurationError('Isolated preview API is not configured.');
  }

  // Vercel injects this short-lived project OIDC token into each Function
  // invocation. Trusted Sources expects it under a different upstream header.
  // Never accept the outbound header from callers, use a build-time token,
  // or expose the credential to the browser.
  const identity = req.headers['x-vercel-oidc-token'];
  if (typeof identity !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(identity)) {
    throw new PreviewBackendConfigurationError('Preview service identity is unavailable.');
  }

  return {
    url: new URL(PREVIEW_API + path),
    headers: {
      Accept: 'application/json',
      'x-vercel-trusted-oidc-idp-token': identity,
    },
  };
}

export async function fetchPreviewJson(url, { method = 'GET', headers, body, timeout }) {
  const upstream = await fetch(url, {
    method, headers, body,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeout),
  });
  if (upstream.status >= 500) throw new Error('Preview API unavailable.');
  // Deployment protection can return an HTML login/error page (e.g. 401).
  // Do not pass it through as an application authentication response.
  const type = upstream.headers?.get('content-type');
  if (type && !/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(type)) {
    throw new Error('Preview API returned a non-JSON response.');
  }
  return { status: upstream.status, data: await upstream.json() };
}

export function previewFailure(res, error, message) {
  if (error instanceof PreviewBackendConfigurationError) {
    return res.status(503).json({
      success: false,
      message: 'The isolated preview connection is not configured or its service identity is unavailable.',
    });
  }
  return res.status(502).json({ success: false, message });
}
