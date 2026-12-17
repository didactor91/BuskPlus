import { defineConfig } from '@playwright/test';

// T-026: axe-core accessibility audit of the production build, served by
// `vite preview` (SPA fallback enabled for the History API router).
// Kept as a separate config so the existing `tests/e2e` behavior of
// playwright.config.ts stays untouched; run with `npm run audit:a11y`.
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: process.env['A11Y_BASE_URL'] ?? 'http://localhost:4174',
    // Optional explicit Chromium binary (Playwright 1.66 registry build is
    // not installed locally); unset in CI where `playwright install` runs.
    launchOptions: process.env['A11Y_CHROMIUM_PATH']
      ? { executablePath: process.env['A11Y_CHROMIUM_PATH'] }
      : {},
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'es-ES',
  },
  webServer: {
    command: 'npx vite preview --port 4174 --strictPort',
    cwd: new URL('../../apps/web', import.meta.url).pathname,
    url: 'http://localhost:4174',
    timeout: 60_000,
    reuseExistingServer: !process.env['CI'],
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: { browserName: 'chromium' },
    },
  ],
});
