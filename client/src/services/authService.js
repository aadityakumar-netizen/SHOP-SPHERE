import api from './api';
import { isPreview } from '../utils/previewMode';

async function accountRequest(action, credentials) {
  const response = await api.request({
    method: action === 'me' ? 'GET' : 'POST',
    ...(isPreview
      ? { baseURL: '/', url: '/api/preview-auth', params: { action }, timeout: 15000 }
      : { url: '/auth/' + action }),
    data: credentials,
  });
  if (!response.data?.user || (action !== 'me' && !response.data.token)) {
    throw new Error('ShopSphere could not confirm your account. Please try signing in again.');
  }
  return response.data;
}

export const authService = {
  register: credentials => accountRequest('register', credentials),
  login: credentials => accountRequest('login', credentials),
  getMe: () => accountRequest('me'),
};

export default authService;
