/**
 * Playwright — Nest API smoke (request) + fullstack UI.
 * Fullstack needs Vite :3375 + Nest :18900 (+ Redis/worker for async jobs).
 */
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 60 * 1000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'tests/playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3375',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'api',
      testMatch: /(?:auth-node-login|api-modules)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'ui-fullstack',
      testMatch: /.*-fullstack\.ui\.spec\.ts$/,
      timeout: 6 * 60 * 1000,
      expect: { timeout: 30_000 },
      use: {
        ...devices['Desktop Chrome'],
        screenshot: 'on',
        video: 'retain-on-failure',
        actionTimeout: 30_000,
        navigationTimeout: 60_000,
      },
    },
  ],
});
