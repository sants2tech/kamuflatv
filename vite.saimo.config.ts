import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'saimo-player/dist',
    emptyOutDir: true,
    target: 'es2022',
    lib: {
      entry: 'saimo-player/main.tsx',
      formats: ['es'],
      fileName: () => 'player.js',
      cssFileName: 'player',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
