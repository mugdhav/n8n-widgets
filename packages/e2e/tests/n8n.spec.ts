// Author: Mugdha Vairagade
// Live n8n tests. Skipped unless N8N_TEST_URL is set and the profile holds a session
// (run `pnpm --filter @n8n-est/e2e login` once). Never touches credentials.
import { join } from "node:path";
import { expect, test, type BrowserContext, type ConsoleMessage, type Page, type Route } from "@playwright/test";
import { launchWithExtension, launchWithoutExtension, profileExists } from "../src/launch";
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
  '[data-test-id="canvas-add-first-step-button"]', // empty canvas on /workflow/new, seen on 3.5.5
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
    if (context && loggedIn) await reportSavedWorkflows(context).catch(() => undefined);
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

  test("adding a Wait 5 s node raises the pill by ≥ 5 s within 1 s", async () => {
    extErrors.length = 0;
    await openNewWorkflow(page);
    // A new workflow autosaves on n8n Cloud once it is edited. Writes to the workflow API are
    // blocked for this test so that no workflow is created; afterAll reports one if n8n saved anyway.
    await blockWorkflowWrites(page);
    try {
      await expect(page.locator(`${HOST} .pill .num`).first()).toBeVisible({ timeout: 10_000 });
      const before = await pillSeconds(page);

      await pasteIntoCanvas(page, {
        nodes: [
          {
            id: "e2e-wait-5s",
            name: "Wait",
            type: "n8n-nodes-base.wait",
            typeVersion: 1.1,
            position: [240, 300],
            parameters: { amount: 5, unit: "seconds" },
          },
        ],
        connections: {},
      });
      // The clock starts when n8n has drawn the node, so n8n's own paste handling is not counted.
      await page.locator('[data-test-id="canvas"] .vue-flow__node').first().waitFor({ state: "visible", timeout: 10_000 });
      await expect
        .poll(() => pillSeconds(page), { timeout: 1_000, intervals: [50, 100, 100, 200] })
        .toBeGreaterThanOrEqual(before + 5);
      expect(extErrors).toEqual([]);
      await page.screenshot({ path: join(ARTIFACTS_DIR, "n8n-wait-5s.png") });
    } finally {
      await rememberWorkflowId(page);
      await page.unroute(WORKFLOW_API, blockWrites);
    }
  });

  test("disabling the extension leaves the editor unchanged", async () => {
    extErrors.length = 0;
    const withExt = await editorSignature(page);
    await rememberWorkflowId(page);
    expect(await page.locator(HOST).count(), "extension is on: its host element exists").toBe(1);
    expect(extErrors).toEqual([]);
    expect(withExt.length, "the editor rendered").toBeGreaterThan(5);

    // Same profile (same session), extensions off.
    await context.close();
    const off = await launchWithoutExtension();
    try {
      const offPage = off.pages()[0] ?? (await off.newPage());
      const withoutExt = await editorSignature(offPage);
      expect(await offPage.locator(HOST).count(), "extension is off: no host element").toBe(0);
      expect(withoutExt).toEqual(withExt);
    } finally {
      await off.close();
      // Reopen so that afterAll still has a live context.
      context = await launchWithExtension();
      page = context.pages()[0] ?? (await context.newPage());
    }
  });
});

const WORKFLOW_API = /\/rest\/workflows(\/|\?|$)/;

/** Aborts every write to the workflow API; reads go through. */
const blockWrites = (route: Route) => {
  const m = route.request().method();
  return m === "GET" || m === "HEAD" || m === "OPTIONS" ? route.continue() : route.abort("blockedbyclient");
};

async function blockWorkflowWrites(p: Page): Promise<void> {
  await p.route(WORKFLOW_API, blockWrites);
}

async function openNewWorkflow(p: Page): Promise<void> {
  await p.goto(`${BASE}/workflow/new`, { waitUntil: "domcontentloaded" });
  await p.locator(CANVAS_READY).first().waitFor({ state: "visible", timeout: 20_000 });
}

/** Workflow ids this run opened, to check in afterAll that none was saved on the server. */
const openedIds = new Set<string>();

async function rememberWorkflowId(p: Page): Promise<void> {
  const m = /\/workflow\/([^/?#]+)/.exec(new URL(p.url()).pathname);
  if (m && m[1] !== "new") openedIds.add(m[1]!);
}

/**
 * Read-only safety check: n8n is not supposed to have saved any workflow this run opened.
 * A saved one is reported (never deleted here); delete it by hand.
 */
async function reportSavedWorkflows(ctx: BrowserContext): Promise<void> {
  for (const id of openedIds) {
    const res = await ctx.request.get(`${BASE}/rest/workflows/${id}`).catch(() => undefined);
    if (res?.ok()) console.warn(`e2e: workflow ${id} exists on the server. Delete it by hand if it is a leftover of this run.`);
  }
}

/** The pill's time in seconds, parsed from its text (for example "≥ 5.1s" gives 5.1). */
async function pillSeconds(p: Page): Promise<number> {
  const text = await p.locator(`${HOST} .pill .num`).first().innerText();
  const m = /(\d+(?:\.\d+)?)s/.exec(text);
  if (!m) throw new Error(`pill time not readable: ${JSON.stringify(text)}`);
  return Number(m[1]);
}

/** Paste workflow JSON onto the canvas the way Ctrl+V does: a paste event carrying text/plain. */
async function pasteIntoCanvas(p: Page, workflow: unknown): Promise<void> {
  await p.evaluate((json) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", json);
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, JSON.stringify(workflow));
}

/** Ids that come and go on their own (toasts, banners, popups): left out of the comparison. */
const TRANSIENT_IDS = "notification|toast|banner|survey|updates|credits|modal|tooltip|popper|loading|spinner|unread|chat|assistant";

/**
 * The sorted data-test-id values inside n8n's own `#app`, ignoring our host element and
 * transient ids. The extension adds nothing under `#app`, so with it off the set must be equal.
 */
async function editorSignature(p: Page): Promise<string[]> {
  await openNewWorkflow(p);
  await p.waitForTimeout(3_000);
  return p.evaluate(
    ([host, transient]) => {
      const skip = new RegExp(transient!, "i");
      const ids = new Set<string>();
      for (const el of Array.from(document.querySelectorAll("#app [data-test-id]"))) {
        if (el.closest(host!)) continue;
        const id = el.getAttribute("data-test-id") ?? "";
        if (id && !skip.test(id)) ids.add(id);
      }
      return [...ids].sort();
    },
    [HOST, TRANSIENT_IDS] as const,
  );
}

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
