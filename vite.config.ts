// Application web (React et Vite). En développement, /api va vers l'API de l'application (PORT_APP).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        ecrire: fileURLToPath(new URL('web/index.html', import.meta.url)),
        // Essai du rendu de la ville en Three.js (npm run ville)
        ville: fileURLToPath(new URL('web/essai-ville.html', import.meta.url)),
      },
    },
  },
  server: {
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT_APP ?? 3000}` },
  },
});
