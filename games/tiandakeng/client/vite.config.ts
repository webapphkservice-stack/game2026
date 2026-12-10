import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig({
  base: '/tiandakeng/',
  resolve: {
    alias: {
      '@shared': shared,
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    fs: {
      allow: ['..'],
    },
    proxy: {
      '/tiandakeng/ws': {
        target: 'ws://127.0.0.1:8787',
        ws: true,
        rewrite: p => p.replace(/^\/tiandakeng/, ''),
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
