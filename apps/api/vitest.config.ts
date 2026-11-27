import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test boots a PGlite database and migrates it, which takes seconds under a full
    // Turborepo run.
    testTimeout: 30_000,
  },
});
