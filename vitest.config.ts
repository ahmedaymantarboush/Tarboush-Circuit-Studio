import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { workspaceProjectsPlugin } from './vite.config';

export default defineConfig({
  plugins: [react(), workspaceProjectsPlugin() as any],
  test: {
    environment: 'jsdom',
    globals: true,
    // Corpus dump: records what every test's engine printed so a language change can be diffed across two builds. Empty unless
    // CORPUS_DUMP_DIR is set, so the gate and ordinary test runs are untouched. See scripts/corpus-dump-merge.mjs.
    setupFiles: process.env.CORPUS_DUMP_DIR ? ['./src/__tests__/helpers/corpusDump.setup.ts'] : [],
    // The esp32sim checkout is vendored third-party source; its tests are not part of this repo's unit suite.
    exclude: [...configDefaults.exclude, '**/.esp32sim-src/**'],
    // Local only: `npm run coverage:sim`. Scope is the simulation engine; widen `include` as tests grow.
    coverage: {
      provider: 'v8',
      include: ['src/simulation/**/*.ts'],
      reporter: ['text-summary', 'text', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
