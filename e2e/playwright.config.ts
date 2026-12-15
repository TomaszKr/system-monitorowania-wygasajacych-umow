import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1, // scenarios share one demo DB
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  outputDir: '/tmp/pw-output',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://nginx:8080',
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } }],
});
