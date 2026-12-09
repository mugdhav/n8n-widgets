// Author: Mugdha Vairagade
// Live n8n tests. Skipped unless N8N_TEST_URL is set and the profile holds a session
// (run `pnpm --filter @n8n-est/e2e login` once). Never touches credentials.
import { join } from "node:path";
import { expect, test, type BrowserContext, type ConsoleMessage, type Page } from "@playwright/test";
import { launchWithExtension, profileExists } from "../src/launch";
import { ARTIFACTS_DIR, n8nTestUrl } from "../src/paths";

const BASE = n8nTestUrl();
/** Custom element tag WXT creates for `createShadowRootUi({ name })`. */
const HOST = "n8n-run-estimator";
/** Pages n8n shows when there is no session. */
const SIGNIN = /\/(signin|login|signup|setup)/;
/**
 * Canvas-ready signals in the n8n 2.x/3.x editor (Vue Flow canvas): a rendered node, or the
 * empty-canvas "add first step" button on /workflow/new.
 */
const CANVAS_READY = [
  '[data-test-id="canvas"] .vue-flow__node',
  '[data-test-id="canvas-node"]',
  '[data-test-id="canvas-plus-button"]',
  '[data-test-id="canvas-add-button"]',
].join(", ");

test.describe.serial("n8n Cloud editor", () => {
  test.skip(!BASE, "N8N_TEST_URL is not set");
  test.skip(!profileExists(), "No profile: run `pnpm --filter @n8n-est/e2e login` first");

  let context: BrowserContext;
  let page: Page;
  let loggedIn = false;
  const extErrors: string[] = [];

  test.beforeAll(async () => {
    context = await launchWithExtension();
    page = context.pages()[0] ?? (await context.newPage());
    page.on("console", (msg: ConsoleMessage) => {
      if (msg.type() === "error" && fromExtension(msg.location().url, msg.text())) extErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      if (fromExtension(err.stack ?? "", err.message)) extErrors.push(err.message);
    });
    await page.goto(`${BASE}/home/workflows`, { waitUntil: "domcontentloaded" });
    // Without a session n8n redirects client-side to its sign-in page, after the first paint of
    // /home/workflows. So wait for a sign-in URL for a few seconds instead of accepting /home at
    // once. Only the URL is inspected.
    const redirected = await page
      .waitForURL((u) => SIGNIN.test(u.pathname), { timeout: 8_000 })
      .then(() => true)
      .catch(() => false);
    loggedIn = !redirected && !SIGNIN.test(new URL(page.url()).pathname);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test.beforeEach(() => {
    test.skip(!loggedIn, "Profile has no n8n session: run `pnpm --filter @n8n-est/e2e login`");
  });

  test("extension loads; /home/workflows has no pill and no extension errors", async () => {
    expect(await extensionId(context), "extension is installed").toMatch(/^[a-p]{32}$/);

    extErrors.length = 0;
    await page.goto(`${BASE}/home/workflows`, { waitUntil: "load" });
    // Content script polls the URL every 500 ms; give it several ticks.
    await page.waitForTimeout(2_000);
    await expect(page.locator(HOST)).toHaveCount(0);
    await expect(page.locator(`${HOST} .pill`)).toHaveCount(0);
    expect(extErrors).toEqual([]);
  });

  test("/workflow/new shows the pill inside a shadow root within 3 s", async () => {
    extErrors.length = 0;
    await page.goto(`${BASE}/workflow/new`, { waitUntil: "domcontentloaded" });
    await expect(page.locator(`${HOST} .pill`)).toBeVisible({ timeout: 3_000 });
    const inShadow = await page.evaluate(
      (tag) => !!document.querySelector(tag)?.shadowRoot?.querySelector(".pill"),
      HOST,
    );
    expect(inShadow, "pill lives in the host's shadow root").toBe(true);
    expect(extErrors).toEqual([]);
    // The pill mounts before the canvas has rendered: wait for canvas content before the shot.
    await page.locator(CANVAS_READY).first().waitFor({ state: "visible", timeout: 20_000 });
    await page.screenshot({ path: join(ARTIFACTS_DIR, "n8n-workflow-new.png") });
  });

  test.fixme("adding a Wait 5 s node raises the pill by ≥ 5 s within 1 s", async () => {
    // Needs the live-edit adapter (W3-B); the pill currently shows a mock estimate.
  });

  test.fixme("disabling the extension leaves the editor unchanged", async () => {
    // Needs the live adapter (W3-B) to compare the editor DOM with and without the extension.
  });
});

function fromExtension(where: string, text: string): boolean {
  return where.includes("chrome-extension://") || text.includes(HOST);
}

/** Extension ID from its service worker if any, else from chrome://extensions. */
async function extensionId(context: BrowserContext): Promise<string | undefined> {
  const sw = context.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://"));
  if (sw) return new URL(sw.url()).host;
  const p = await context.newPage();
  try {
    await p.goto("chrome://extensions");
    const item = p.locator("extensions-item").first();
    await item.waitFor({ state: "attached", timeout: 5_000 });
    return (await item.getAttribute("id")) ?? undefined;
  } finally {
    await p.close();
  }
}
