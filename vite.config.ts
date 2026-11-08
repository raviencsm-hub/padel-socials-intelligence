import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  root: 'src/web',
  plugins: [react()],
  build:
    mode === 'personal'
      ? // Personal mode: one self-contained page (inlined afterwards by scripts/build-personal.mjs).
        { outDir: '../../dist/personal', emptyOutDir: true, assetsInlineLimit: 100_000_000, rollupOptions: { output: { inlineDynamicImports: true } } }
      : { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api/': 'http://localhost:8787' },
  },
}));
