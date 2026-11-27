import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // The Express API (npm run dev in the project root). Override with VITE_API_PROXY in frontend/.env.
  const API = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_PROXY || 'http://localhost:5050';

  return {
    plugins: [react()],
    resolve: {
      // The shared pages live in ../components and import react/axios/the router; always use this app's copy.
      dedupe: ['react', 'react-dom', 'react-router-dom', 'axios'],
    },
    server: {
      fs: { allow: ['..'] }, // serve ../components
      proxy: {
        // Same-origin /api calls, so the login cookie set by the API is sent with every request.
        '/api': {
          target: API,
          changeOrigin: true,
          // The API only accepts sign-in/sign-out requests from its own origin (APP_ORIGIN); requests
          // through this dev proxy come from the same machine, so present them with the API's origin.
          configure: (proxy) => proxy.on('proxyReq', (req) => { if (req.getHeader('origin')) req.setHeader('origin', API); }),
        },
      },
    },
  };
});
