import { defineConfig } from '@playwright/test';

/**
 * End-to-end smoke tests.
 *
 * Run once with `npx playwright install chromium`, then `npm run test:e2e`.
 * These tests are intentionally shallow: they prove the game boots, the
 * canvas is present, and a level can be started. Extend them as you go.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:4317',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4317 --strictPort',
    // Always test what a judge gets: no AI settings, even when the developer
    // has a `.env.local` that switches the AI companion on.
    env: { VITE_AI_BASE_URL: '' },
    url: 'http://localhost:4317',
    timeout: 180_000,
    reuseExistingServer: false,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
