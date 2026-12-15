import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname), "server-only": path.resolve(import.meta.dirname, "test/server-only.ts") } },
  // Each test file gets its own in-memory database (vitest isolates module state per file).
  test: { environment: "node", include: ["test/**/*.test.ts"], env: { OBELISK_DB: ":memory:", OBELISK_PUBLIC_URL: "https://obelisk.test", OBELISK_RP_ID: "obelisk.test" } },
});
