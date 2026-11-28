import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "packages/*/test/**/*.test.ts"],
    // Playwright specs (packages/e2e) run under `pnpm --filter @n8n-est/e2e test`, never vitest.
    exclude: [...configDefaults.exclude, "packages/e2e/**"],
    benchmark: { include: ["packages/*/bench/**/*.bench.ts"] },
  },
});