import { defineConfig } from 'vitest/config';

// The new 3D build lives at /game.html while the shipped 2D build keeps /index.html.
// Swapping the two entries is a Phase 8 decision — until then both are reachable.
export default defineConfig({
  base: './',
  publicDir: 'public',
  server: { port: 5175, strictPort: true },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { game: 'game.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
