/**
 * Playwright — Nest API smoke (request) + UI route smoke (Chromium).
 * UI project needs Vite :3375 + Nest :18900; seed login via Nest client-user API.
 */
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 60 * 1000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 2 : 0,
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
      name: 'ui',
      testMatch: /(?:ui-routes|knowledge-ui|list-detail-ui)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
