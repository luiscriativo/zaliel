// Build estático do visualizador: tudo com caminhos relativos, para funcionar em qualquer
// pasta de qualquer servidor (ex.: http://servidor/zaliel/).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@zaliel/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@zaliel/renderer': resolve(__dirname, '../../packages/renderer/src/index.ts'),
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'app',
    emptyOutDir: true,
    // o wasm e as fontes ficam como arquivos (nada embutido em base64)
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
  },
});
