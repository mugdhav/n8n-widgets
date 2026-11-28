// Author: Mugdha Vairagade
import { defineConfig } from "@playwright/test";
import { PLAYGROUND_PORT } from "./src/paths";

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // One persistent profile cannot be opened twice: run serially.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  outputDir: "test-results",
  reporter: [["list"]],
  use: { channel: "chromium" },
  webServer: {
    command: `pnpm --filter @n8n-est/playground build && pnpm --filter @n8n-est/playground preview --port ${PLAYGROUND_PORT} --strictPort`,
    url: `http://localhost:${PLAYGROUND_PORT}/`,
    cwd: "../..",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
