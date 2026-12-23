import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_SHOPSPHERE_ISOLATED_PREVIEW': JSON.stringify(
      process.env.VERCEL_ENV === 'preview' ||
      ['feat/personalized-recommendations', 'feat/ui-ux-redesign'].includes(process.env.VERCEL_GIT_COMMIT_REF)
    ),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
