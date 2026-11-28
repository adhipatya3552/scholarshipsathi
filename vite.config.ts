import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true,
    // Unit tests only: Playwright suites live in e2e/ (run via `npx playwright test`),
    // node:test suites live in lambda/ (run via `node --test lambda/`),
    // backups/ holds timestamped source copies, never executed.
    exclude: ['e2e/**', 'backups/**', 'lambda/**', 'node_modules/**'],
  },
})
