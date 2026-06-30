import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add token to requests
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Handle response errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const code = error.response?.data?.code;
      const errMsg = error.response?.data?.error || '';

      // Only hard-logout on explicit session invalidation or token expiry.
      // Do NOT redirect on transient DB errors that happen to return 401
      // (e.g. pool timeout during session check right after a class ends).
      const isRealAuthFailure =
        code === 'SESSION_INVALIDATED' ||
        code === 'ACCOUNT_SUSPENDED' ||
        code === 'ACCOUNT_DEACTIVATED' ||
        errMsg.includes('Token expired') ||
        errMsg.includes('logged in on another device') ||
        errMsg.includes('No authentication token');

      if (isRealAuthFailure) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
      // For other 401s (e.g. transient DB timeout), just reject — let the
      // caller handle it (show a toast, retry, etc.) without logging the user out.
    }
    return Promise.reject(error);
  }
);

export default api;
