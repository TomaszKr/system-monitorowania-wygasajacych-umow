/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In dev (`vite`), /api is proxied to the backend; in production nginx does it (same origin, no CORS).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
  // Vitest blanks CSS by default; keep `?raw` imports so contrast.test.ts can read the colour tokens.
  test: { css: { include: [/\.css\?raw$/] } },
});
