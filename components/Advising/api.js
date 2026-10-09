// Shared axios instance for Person 5's pages.
// Assumes the login (Req 1) stores the JWT in localStorage under "token" and that the React
// dev server proxies /api to the Express server. If your login stores it elsewhere, change getToken().
import axios from 'axios';

const getToken = () => localStorage.getItem('token');

const api = axios.create({ baseURL: '/api' });
api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const errorMessage = (err) =>
  err?.response?.data?.message || (err?.response ? `Request failed (${err.response.status})` : 'Cannot reach the server');

export const formatDate = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

// Compact form for table cells, e.g. "10 Oct, 18:00" (full date shown on hover via formatDate).
export const formatShortDate = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const formatGpa = (g) => (g == null ? '—' : Number(g).toFixed(2));

export default api;
