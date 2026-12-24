import { defineConfig } from '@playwright/test'

/**
 * End-to-end tests in a real browser, with the real API and a fresh local
 * PostgreSQL database. Only Supabase Auth is replaced by a stand-in
 * (backend/tests/e2e). Needs E2E_DATABASE_URL and Google Chrome; see
 * docs/testing-guide.md.
 */
const python = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'
const phone = { width: 360, height: 740 }

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.e2e/results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Every test opens its own accounts, so they can run side by side.
  fullyParallel: true,
  // Each one is a browser of its own: more would need too much memory on a small laptop.
  workers: 3,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'chrome',
    viewport: phone,
    hasTouch: true,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    actionTimeout: 10_000,
    // Slow. To see what happened step by step: npx playwright test --trace retain-on-failure
    trace: 'off',
  },
  webServer: [
    {
      command: `${python} -m tests.e2e.stack`,
      cwd: '../backend',
      url: 'http://127.0.0.1:8100/api/v1/health',
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      // The production build, served like a web host would.
      command: 'npx vite build --outDir node_modules/.e2e/dist --emptyOutDir && npx vite preview --outDir node_modules/.e2e/dist --port 4173 --strictPort',
      url: 'http://localhost:4173',
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_SUPABASE_URL: 'http://127.0.0.1:8101',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'e2e-publishable-key',
        VITE_SUPABASE_ANON_KEY: '',
        VITE_API_BASE_URL: 'http://127.0.0.1:8100',
        VITE_APP_URL: '',
      },
    },
  ],
})
