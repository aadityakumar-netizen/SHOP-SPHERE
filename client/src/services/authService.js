import api from './api';
import { isPreview } from '../utils/previewMode';

async function accountRequest(action, credentials, { signal } = {}) {
  const response = await api.request({
    method: action === 'me' ? 'GET' : 'POST',
    ...(isPreview
      ? { baseURL: '/', url: '/api/preview-auth', params: { action }, timeout: 15000 }
      : { url: '/auth/' + action }),
    data: credentials,
    signal,
  });
  if (!response.data?.user || (action !== 'me' && !response.data.token)) {
    throw new Error('ShopSphere could not confirm your account. Please try signing in again.');
  }
  return response.data;
}

export const authService = {
  register: (credentials, options) => accountRequest('register', credentials, options),
  login: (credentials, options) => accountRequest('login', credentials, options),
  getMe: () => accountRequest('me'),
};

export default authService;
