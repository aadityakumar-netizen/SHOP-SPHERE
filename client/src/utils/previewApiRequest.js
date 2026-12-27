// Never allow a preview request to use a caller-selected origin or direct
// backend URL. The server-side proxy independently validates every path.
export function routePreviewApiRequest(config) {
  const url = config.url;
  if (url === '/api/preview-auth' || url === 'api/preview-auth') {
    return { ...config, baseURL: '/', url: '/api/preview-auth' };
  }
  if (typeof url !== 'string' || !/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(url)) {
    throw new Error('Unsupported preview API request.');
  }
  return {
    ...config, baseURL: '/', url: '/api/preview-store',
    params: { ...config.params, path: url },
  };
}
