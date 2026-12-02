import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// libsodium-wrappers-sumo 0.7.x ships a broken ES-module build (it imports a file that lives in
// another package). Its CommonJS build is complete, so every import is pointed there.
const libsodiumCjs = fileURLToPath(
  new URL('./node_modules/libsodium-wrappers-sumo/dist/modules-sumo/libsodium-wrappers.js', import.meta.url),
);

// Laptop setup: Vite serves the app on :5173 and passes /api to Django on :8000,
// so the browser sees one origin (cookies stay SameSite=Strict).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: [{ find: /^libsodium-wrappers-sumo$/, replacement: libsodiumCjs }] },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } },
  },
  build: { sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
