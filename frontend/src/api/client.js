import axios from 'axios';

const client = axios.create({ baseURL: '/api' });

client.interceptors.request.use((config) => {
  try {
    const { token } = JSON.parse(localStorage.getItem('guc-auth')) || {};
    if (token) config.headers.Authorization = `Bearer ${token}`;
  } catch { /* no stored session */ }
  return config;
});

export const errorMessage = (err) =>
  err.response?.data?.message || (err.request ? 'Cannot reach the server. Check your connection and try again.' : 'Something went wrong. Please try again.');

export default client;
