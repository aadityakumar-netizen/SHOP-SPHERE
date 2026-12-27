import axios from 'axios';
import { isPreview } from '../utils/previewMode';
import { routePreviewApiRequest } from '../utils/previewApiRequest';

const api = axios.create({
  baseURL: isPreview ? '/' : (import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1'),
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: isPreview ? 16000 : 10000,
});

// Request interceptor to attach JWT token if present
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('shopsphere_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return isPreview ? routePreviewApiRequest(config) : config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for consistent error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error.response?.data?.message ||
      error.message ||
      'An unexpected error occurred. Please try again.';
    const customError = new Error(message);
    if (error.response?.data) {
      customError.data = error.response.data;
    }
    if (error.response) customError.status = error.response.status;
    return Promise.reject(customError);
  }
);

export default api;
