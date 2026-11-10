import { defineConfig, devices } from '@playwright/test';

// Browser end-to-end tests (e2e/*.spec.ts) against e2e/server.ts: the real app on the mock Buffer, nothing external.
// Each project gets its own world, so desktop and phone runs never share state. Locally the installed Chrome is used;
// CI installs Playwright's Chromium.
const chrome = process.env.CI ? {} : { channel: 'chrome' as const };

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...chrome, baseURL: 'http://localhost:4401', viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...chrome, baseURL: 'http://localhost:4402' } },
  ],
  webServer: [4401, 4402].map((port) => ({
    command: `npx tsx e2e/server.ts ${port}`,
    url: `http://localhost:${port}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  })),
});
