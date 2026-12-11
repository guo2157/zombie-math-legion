import { defineConfig } from 'vitest/config';

// One entry, one game: `index.html` loads the Three.js build, and `/` is the game.
// `mpa` (not the SPA fallback) so an unknown path like /legacy/ is a real 404, not a mirror of the game.
export default defineConfig({
  base: './',
  appType: 'mpa',
  publicDir: 'public',
  server: { port: 5175, strictPort: true },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { main: 'index.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
