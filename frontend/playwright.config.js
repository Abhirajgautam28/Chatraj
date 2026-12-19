import { defineConfig, devices } from '@playwright/test';

// The suite expects the frontend (Vite dev server or preview), the backend, MongoDB and Redis to be
// running already (CI starts them). Override targets with E2E_BASE_URL / E2E_BACKEND_URL.
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:5173';

export default defineConfig({
  testDir: './playwright/tests',
  timeout: 120 * 1000,
  expect: { timeout: 8000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL,
    trace: 'off',
    headless: true,
    viewport: { width: 1366, height: 768 },
    actionTimeout: 15 * 1000,
    launchOptions: {
      // Lets sandboxes without a downloadable browser point at an existing Chromium binary.
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
      args: (process.env.PLAYWRIGHT_CHROMIUM_ARGS || '').split(' ').filter(Boolean),
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  outputDir: 'test-results/playwright',
});
