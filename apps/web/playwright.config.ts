import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end: `next start` (after `pnpm build`) against e2e/mock-backend.mjs, which stands in for
 * Jellyfin, Radarr and the worker. A fresh database per run (.e2e/). The "setup" project registers
 * the owner passkey through a CDP virtual authenticator, signs out, signs in again and saves the
 * session for the desktop and phone projects.
 */
const PORT = 3100;
const MOCK = 4599;
export const BASE = `http://localhost:${PORT}`;
export const SETUP_TOKEN = "e2e-setup-token-0123456789";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: BASE, trace: "retain-on-failure" },
  projects: [
    { name: "api", testMatch: /api\.spec\.ts/ },
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "desktop", testMatch: /app\.spec\.ts/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"], storageState: ".e2e/owner.json" } },
    { name: "phone", testMatch: /app\.spec\.ts/, dependencies: ["setup"], use: { ...devices["Pixel 7"], storageState: ".e2e/owner.json" } },
  ],
  webServer: [
    { command: `node e2e/mock-backend.mjs`, url: `http://127.0.0.1:${MOCK}/healthz`, env: { MOCK_PORT: String(MOCK) }, reuseExistingServer: false },
    {
      command: `rm -rf .e2e && mkdir -p .e2e && next start -p ${PORT}`,
      url: `${BASE}/api/v1/health`,
      reuseExistingServer: false,
      env: {
        OBELISK_DB: ".e2e/obelisk.db",
        OBELISK_PUBLIC_URL: BASE,
        OBELISK_RP_ID: "localhost",
        OBELISK_SETUP_TOKEN: SETUP_TOKEN,
        OBELISK_SETUP_TOKEN_ISSUED: String(Math.floor(Date.now() / 1000)),
        OBELISK_INTERNAL_TOKEN: "e2e-internal-token",
        JELLYFIN_URL: `http://127.0.0.1:${MOCK}`,
        JELLYFIN_ADMIN_PASSWORD: "x",
        JELLYFIN_OWNER_PASSWORD: "x",
        WORKER_URL: `http://127.0.0.1:${MOCK}/worker`,
        RADARR_URL: `http://127.0.0.1:${MOCK}/radarr`,
        RADARR_API_KEY: "e2e-radarr",
        SONARR_URL: `http://127.0.0.1:${MOCK}/sonarr`,
        SONARR_API_KEY: "x",
        LIDARR_URL: `http://127.0.0.1:${MOCK}/lidarr`,
        LIDARR_API_KEY: "x",
        PROWLARR_URL: `http://127.0.0.1:${MOCK}/prowlarr`,
        PROWLARR_API_KEY: "x",
      },
    },
  ],
});
