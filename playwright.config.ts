// Playwright for Snack Deal Finder: Chromium only (the cloud container has no WebKit; real iPhones
// are a manual check, docs/07). Run the app first:  npm run dev -- --port-base 9500
// Then:  npm run test:e2e                      every project
//        npx playwright test --project=iphone-390
//        npx playwright test --project=harness  (the harness's own self-test, needs no app)
// Environment: E2E_PORT_BASE (default 9500), E2E_BASE_URL, E2E_START_SERVER=1, E2E_WORKERS.
import { defineConfig, devices } from '@playwright/test';
import { baseURL, portBase, startServer, stubURL } from './tests/e2e/helpers/env.ts';

/** A Playwright device preset, forced to Chromium (presets name WebKit for iPhones). */
function chromiumDevice(name: keyof typeof devices, viewport?: { width: number; height: number }) {
  const { defaultBrowserType: _ignored, ...preset } = devices[name]!;
  return { ...preset, browserName: 'chromium' as const, ...(viewport ? { viewport, screen: viewport } : {}) };
}

const common = {
  locale: 'en-US',
  timezoneId: 'America/New_York',
} as const;

// Tests that must hold at every size (layout, tap targets, axe, text zoom) carry the tag @layout.
// Everything else (flows, API checks) runs on the main phone and on desktop only.
const LAYOUT = /@layout/;

const appProject = {
  testMatch: /.*\.spec\.ts$/,
  testIgnore: /\.selftest\.spec\.ts$/,
  dependencies: ['preflight'] as string[],
};

export default defineConfig({
  testDir: './tests/e2e',
  // NOT test-results/: Playwright empties its output folder on every run, and the UI builders
  // keep screenshots in test-results/screens/<agent>/.
  outputDir: './test-results/pw',
  fullyParallel: false,
  // One app server keeps one set of stores, so specs share state. Raise it only with unique data per test.
  workers: Number(process.env.E2E_WORKERS ?? 1),
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL,
    ...common,
    trace: 'off', // turn on only to debug: --trace on
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: 'preflight',
      testMatch: /preflight\.setup\.ts$/,
    },
    {
      // Main phone: every spec.
      name: 'iphone-390',
      ...appProject,
      use: chromiumDevice('iPhone 13', { width: 390, height: 844 }),
    },
    {
      // Smallest supported width (320 CSS px).
      name: 'phone-320',
      ...appProject,
      grep: LAYOUT,
      use: chromiumDevice('iPhone SE', { width: 320, height: 568 }),
    },
    {
      name: 'pixel-7',
      ...appProject,
      grep: LAYOUT,
      use: chromiumDevice('Pixel 7'),
    },
    {
      // Glass must stay readable in dark mode, and nothing may animate.
      name: 'phone-dark',
      ...appProject,
      grep: LAYOUT,
      use: {
        ...chromiumDevice('iPhone 13', { width: 390, height: 844 }),
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      },
    },
    {
      name: 'desktop',
      ...appProject,
      use: chromiumDevice('Desktop Chrome', { width: 1280, height: 800 }),
    },
    {
      // The harness checks itself against a tiny stub server (no app needed).
      name: 'harness',
      testMatch: /\.selftest\.spec\.ts$/,
      use: { ...chromiumDevice('iPhone 13', { width: 390, height: 844 }), baseURL: stubURL },
    },
  ],
  ...(startServer
    ? {
        webServer: {
          command: `node scripts/dev.mjs --port-base ${portBase}`,
          url: baseURL,
          reuseExistingServer: true,
          timeout: 180_000,
          stdout: 'pipe' as const,
          stderr: 'pipe' as const,
        },
      }
    : {}),
});
