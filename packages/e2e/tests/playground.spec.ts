// Author: Mugdha Vairagade
// Playground smoke test. Needs no n8n and no extension: always runs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ARTIFACTS_DIR, FIXTURES_DIR, PLAYGROUND_PORT } from "../src/paths";

test("playground: 03-wait-5s shows a minimum of at least 5.0s", async ({ page }) => {
  const json = readFileSync(join(FIXTURES_DIR, "synthetic/03-wait-5s.json"), "utf8");
  await page.goto(`http://localhost:${PLAYGROUND_PORT}/`);

  await page.locator("textarea.json").fill(json);

  // Panel renders inside the playground's shadow root; Playwright CSS pierces open roots.
  const minTile = page.locator(".panel .tile").filter({ has: page.locator(".tile-label", { hasText: "Minimum" }) });
  const value = minTile.locator(".tile-value");
  await expect(value).toHaveText(/\d+\.\d+s/);

  const text = (await value.textContent()) ?? "";
  const seconds = Number(/(\d+(?:\.\d+)?)s/.exec(text)?.[1]);
  expect(seconds, `Minimum tile text: "${text}"`).toBeGreaterThanOrEqual(5.0);

  await page.screenshot({ path: join(ARTIFACTS_DIR, "playground-03-wait-5s.png"), fullPage: true });
});
