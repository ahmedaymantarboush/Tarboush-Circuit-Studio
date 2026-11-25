import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { workspaceProjectsPlugin } from './vite.config';

export default defineConfig({
  plugins: [react(), workspaceProjectsPlugin() as any],
  test: {
    environment: 'jsdom',
    globals: true,
    // Local only: `npm run coverage:sim`. Scope is the simulation engine; widen `include` as tests grow.
    coverage: {
      provider: 'v8',
      include: ['src/simulation/**/*.ts'],
      reporter: ['text-summary', 'text', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
