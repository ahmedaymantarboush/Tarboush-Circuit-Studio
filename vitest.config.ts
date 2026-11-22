import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { workspaceProjectsPlugin } from './vite.config';

export default defineConfig({
  plugins: [react(), workspaceProjectsPlugin() as any],
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
