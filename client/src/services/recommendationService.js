import axios from 'axios';
import api from './api';
import { shouldSendGuestHeader, sanitizeClientEvent } from '../utils/recommendationHelpers';

function isPreviewMode() {
  return import.meta.env.VITE_VERCEL_ENV === 'preview';
}

function buildGuestHeaders({ isAuthenticated, personalizationEnabled, guestToken }) {
  if (shouldSendGuestHeader({ isAuthenticated, personalizationEnabled, guestToken })) {
    return { 'X-Guest-Session': guestToken };
  }
  return {};
}

async function recRequest({ method = 'GET', subPath, params = {}, data, headers = {} }) {
  const token = localStorage.getItem('shopsphere_token');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  if (isPreviewMode()) {
    const response = await axios.request({
      method,
      url: '/api/preview-recommendations',
      params: method === 'GET' ? { ...params, path: subPath } : { path: subPath },
      data,
      headers: { ...authHeaders, ...headers },
      timeout: 10000,
    });
    return response.data;
  }

  const response = await api.request({
    method,
    url: `/recommendations${subPath}`,
    params: method === 'GET' ? params : undefined,
    data,
    headers,
    timeout: 10000,
  });
  return response.data;
}

export const recommendationService = {
  async createGuestSession() {
    const data = await recRequest({ method: 'POST', subPath: '/guest-session' });
    return data?.guestSessionToken || null;
  },

  async getPersonalized({ limit = 8, exclude = [], context = 'home', actor = {} } = {}) {
    const params = { limit, context };
    if (Array.isArray(exclude) && exclude.length > 0) {
      params.exclude = exclude.join(',');
    }
    return recRequest({
      subPath: '/personalized',
      params,
      headers: buildGuestHeaders(actor),
    });
  },

  async getSimilar(productIdOrSlug, { limit = 6 } = {}) {
    return recRequest({
      subPath: `/similar/${encodeURIComponent(productIdOrSlug)}`,
      params: { limit },
    });
  },

  async getFrequentlyBoughtTogether(productIdOrSlug, { limit = 4 } = {}) {
    return recRequest({
      subPath: `/frequently-bought-together/${encodeURIComponent(productIdOrSlug)}`,
      params: { limit },
    });
  },

  async getTrending({ limit = 8, days = 30 } = {}) {
    return recRequest({
      subPath: '/trending',
      params: { limit, days },
    });
  },

  async getRecentlyViewed({ limit = 8, actor = {} } = {}) {
    return recRequest({
      subPath: '/recently-viewed',
      params: { limit },
      headers: buildGuestHeaders(actor),
    });
  },

  async trackInteraction(payload, actor = {}) {
    const sanitized = sanitizeClientEvent(payload);
    if (!sanitized) return { recorded: false, reason: 'invalid_event' };
    try {
      return await recRequest({
        method: 'POST',
        subPath: '/interactions',
        data: sanitized,
        headers: buildGuestHeaders(actor),
      });
    } catch {
      return { recorded: false, reason: 'network_error' };
    }
  },

  async clearHistory(actor = {}) {
    return recRequest({
      method: 'DELETE',
      subPath: '/history',
      headers: buildGuestHeaders(actor),
    });
  },

  async getPreferences() {
    return recRequest({ subPath: '/preferences' });
  },

  async updatePreferences(personalizationEnabled) {
    return recRequest({
      method: 'PATCH',
      subPath: '/preferences',
      data: { personalizationEnabled: Boolean(personalizationEnabled) },
    });
  },
};

export default recommendationService;
