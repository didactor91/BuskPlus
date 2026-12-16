import { defineConfig, devices } from '@playwright/test';

// T-027: when E2E_BASE_URL points at an already running server (CI, manual
// preview, another host) the suite must not spawn its own server; otherwise
// the run is self-contained: build the web app and serve the production
// bundle (dist) with vite preview, where the service worker registers.
const externalBaseUrl = process.env['E2E_BASE_URL'];

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: externalBaseUrl ?? 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        command: 'npm run build && npm run preview',
        cwd: 'apps/web',
        port: 4173,
        reuseExistingServer: !process.env['CI'],
        timeout: 240_000,
      },
  projects: [
    {
      name: 'mobile-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'mobile-webkit',
      use: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } },
    },
  ],
});
