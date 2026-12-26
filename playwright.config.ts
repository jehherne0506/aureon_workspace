import { defineConfig } from '@playwright/test'

/**
 * End-to-end tests drive the real built app (out/) through Electron.
 * Run `npm run build` first: `npm run e2e` uses what is in out/.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results'
})
