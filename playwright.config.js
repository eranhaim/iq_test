import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests against a throwaway backend (e2e/server.mjs: synthetic
 * assessment fixture, its own Postgres) and the Vite site on :8100.
 *   npx playwright test
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:8100",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node e2e/server.mjs",
      url: "http://localhost:3100/api/health",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "npx vite --port 8100 --strictPort",
      url: "http://localhost:8100",
      env: { API_PORT: "3100" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
