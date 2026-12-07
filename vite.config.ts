// Application web (React et Vite). En développement, /api va vers l'API de l'application (PORT_APP).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT_APP ?? 3000}` },
  },
});
