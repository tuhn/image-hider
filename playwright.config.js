import { defineConfig } from '@playwright/test';
import { FIXTURE_PORT } from './tests/e2e/constants.js';

// The browser itself is launched per test by tests/e2e/helpers.js (persistent context with the
// unpacked extension). Bundled Chromium only: branded Chrome cannot side-load (PLAN B33).
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node scripts/serve-fixtures.mjs ${FIXTURE_PORT}`,
    url: `http://127.0.0.1:${FIXTURE_PORT}/basic.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 10_000,
  },
});
