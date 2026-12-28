import { defineConfig } from '@playwright/test';
const phone = { actionTimeout: 4000, viewport: { width: 393, height: 852 }, hasTouch: true, deviceScaleFactor: 2, locale: 'en-US', timezoneId: 'America/Los_Angeles', acceptDownloads: true, baseURL: 'http://127.0.0.1:4199/workout/' };
const ws = (k: string) => (process.env[k] ? { connectOptions: { wsEndpoint: process.env[k]! } } : {});
export default defineConfig({
  testDir: 'test/browser', fullyParallel: true, workers: 4, timeout: 45000, retries: 0, reporter: [['list']], outputDir: '.cache/results',
  webServer: { command: 'node scripts/serve.mjs', url: 'http://127.0.0.1:4199/workout/', reuseExistingServer: false },
  projects: [{ name: 'chromium', use: { ...phone, browserName: 'chromium', isMobile: true, ...ws('WS_CHROMIUM') } }, { name: 'webkit', use: { ...phone, browserName: 'webkit', ...ws('WS_WEBKIT') } }],
});
