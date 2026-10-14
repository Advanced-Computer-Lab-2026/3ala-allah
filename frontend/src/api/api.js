// The app shell's API client. Same-origin /api (proxied to Express in development), so the HttpOnly
// login cookie set by POST /api/auth/login is sent automatically — the same way the shared pages in
// ../components call the API.
import axios from 'axios';

const api = axios.create({ baseURL: '/api', withCredentials: true });

export const errorMessage = (err) =>
  err?.response?.data?.message || (err?.response ? `Request failed (${err.response.status})` : 'Cannot reach the server');

export default api;
