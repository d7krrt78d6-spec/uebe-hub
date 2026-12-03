import { defineConfig, devices } from "@playwright/test";

// The smoke test runs against the production build (service worker, offline start).
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    serviceWorkers: "allow",
    acceptDownloads: true,
    viewport: { width: 1180, height: 820 },
  },
  projects: [
    // smoke test: Chromium
    { name: "chromium", testIgnore: /backup-large/ },
    // large backup: WebKit, the engine of Safari on the iPad
    { name: "webkit", testMatch: /backup-large/, use: { ...devices["Desktop Safari"], viewport: { width: 1180, height: 820 } } },
  ],
  webServer: {
    command: "npm run build && npx vite preview --port 4173 --host 127.0.0.1 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
