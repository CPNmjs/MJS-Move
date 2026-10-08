import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Tests des Security Rules Firestore (émulateur requis, Java 11+).
 * Lancement : `npm run test:rules` (firebase emulators:exec --only firestore ...).
 */
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.ts'],
    // Un seul émulateur partagé : pas d'exécution parallèle des fichiers.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
