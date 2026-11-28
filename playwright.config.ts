import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 90000,
  use: {
    baseURL: process.env.E2E_BASE ?? 'http://localhost:4173/',
  },
  // Both servers are started automatically for `npx playwright test`.
  // The Vite preview needs dist/ built first (`npm run build`); the
  // Lambda harness serves the same dist/ directory.
  webServer: [
    {
      command: 'npm run preview -- --port 4173 --strictPort',
      port: 4173,
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
    },
    {
      command: 'node lambda/local-server.mjs --port 4174',
      port: 4174,
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
    },
  ],
});
