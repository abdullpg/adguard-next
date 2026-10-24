import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

// Dev: teruskan /control ke backend AdGuard Home (Go) yang berjalan di 127.0.0.1:3000.
const BACKEND = 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [solid()],
  server: {
    port: 5173,
    proxy: {
      '/control': { target: BACKEND, changeOrigin: false },
    },
  },
});
