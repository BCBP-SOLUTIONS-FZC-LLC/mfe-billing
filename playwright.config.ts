// The production harness builds (the real tenant and operator apps on the SDK test platform) in Chromium, Firefox
// and WebKit, with the mock Commercial APIs behind /api, and WCAG 2.1 AA with axe. test/browser/server.mjs serves
// dist/harness-* and starts the mock. `npm run test:browser` builds first. Browsers: npm run test:browser:install
import { defineConfig, devices } from '@playwright/test'

const CI = !!process.env.CI
const PORT = 5313

export default defineConfig({
  testDir: 'test/browser',
  outputDir: 'test-results',
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    trace: CI ? 'on-first-retry' : 'retain-on-failure',
  },
  workers: 1,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'node test/browser/server.mjs',
    env: { PORT: String(PORT), MOCK_PORT: '5314' },
    url: `http://127.0.0.1:${PORT}/__test/state`,
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
})
