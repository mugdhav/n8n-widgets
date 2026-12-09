// Author: Mugdha Vairagade
// Always runs, needs no n8n and no login: the built extension in real Chromium, on a FAKE n8n
// editor page. The page is served by Playwright for an *.app.n8n.cloud URL and holds a Pinia-like
// store shaped like n8n 3.5.5 (see packages/extension/src/adapter/read-editor.ts). It checks the
// whole live path: MAIN-world reader -> postMessage bridge -> estimator -> pill and panel.
// Uses a throwaway profile, never the n8n login profile.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { launchWithExtension } from "../src/launch";

const ORIGIN = "https://e2e-fake.app.n8n.cloud";
const HOST = "n8n-run-estimator";
const SECRET = "sk-FAKE-E2E-SECRET-VALUE";

/** The fake editor: `window.__editor` is what the test changes; n8n's own shapes are copied from 3.5.5. */
const PAGE_HTML = `<!doctype html><html><head><title>fake editor</title></head><body>
<div id="app"></div>
<script>
  const trigger = { id: "t", name: "Start", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [0, 0], parameters: {} };
  const wait = (name, id) => ({ id, name, type: "n8n-nodes-base.wait", typeVersion: 1.1, position: [200, 0],
    parameters: { amount: 5, unit: "seconds", apiKey: "${SECRET}" },
    credentials: { someApi: { id: "cred-1", name: "Mine", data: "${SECRET}" } } });
  const doc = { workflowId: "wf1", hydrated: true, name: "Fake", allNodes: [trigger], connectionsBySourceNode: {}, pinnedDataByNodeName: {} };
  const stores = new Map([
    ["root", { versionCli: "3.5.5" }],
    ["workflows", { workflowId: "wf1" }],
    ["workflowDocuments/wf1@latest", doc],
  ]);
  document.querySelector("#app").__vue_app__ = { config: { globalProperties: { $pinia: { _s: stores } } } };
  window.__editor = { stores, doc, trigger, wait };
  // Record every message so the test can look for leaks.
  window.__messages = [];
  window.addEventListener("message", (e) => { try { window.__messages.push(JSON.stringify(e.data)); } catch (_) {} });
</script></body></html>`;

let context: BrowserContext;
let profileDir: string;

test.beforeAll(async () => {
  profileDir = mkdtempSync(join(tmpdir(), "n8n-est-e2e-"));
  context = await launchWithExtension({ profileDir });
  await context.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: PAGE_HTML }));
});

test.afterAll(async () => {
  await context?.close();
  rmSync(profileDir, { recursive: true, force: true });
});

async function openEditor(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/workflow/wf1`, { waitUntil: "load" });
  return page;
}

const pill = (p: Page) => p.locator(`${HOST} .pill`);

async function pillSeconds(p: Page): Promise<number> {
  const text = await p.locator(`${HOST} .pill .num`).first().innerText();
  const m = /(\d+(?:\.\d+)?)s/.exec(text);
  if (!m) throw new Error(`pill time not readable: ${JSON.stringify(text)}`);
  return Number(m[1]);
}

test.describe("live editor path on a fake n8n 3.5.5 page", () => {
  test("the pill shows the real workflow and follows edits within 1 s", async () => {
    const page = await openEditor();
    await expect(pill(page)).toBeVisible({ timeout: 8_000 });
    // Start: one trigger, no waiting.
    await expect.poll(() => pillSeconds(page), { timeout: 3_000 }).toBeLessThan(1);

    // Add a Wait 5 s node behind the trigger.
    await page.evaluate(() => {
      const e = (window as unknown as { __editor: { doc: Record<string, unknown>; trigger: unknown; wait: (n: string, id: string) => unknown } }).__editor;
      e.doc.allNodes = [e.trigger, e.wait("Wait", "w1")];
      e.doc.connectionsBySourceNode = { Start: { main: [[{ node: "Wait", type: "main", index: 0 }]] } };
    });
    await expect.poll(() => pillSeconds(page), { timeout: 1_000, intervals: [50, 100, 100, 200] }).toBeGreaterThanOrEqual(5);

    // A second Wait in series: 10 s.
    await page.evaluate(() => {
      const e = (window as unknown as { __editor: { doc: Record<string, unknown>; trigger: unknown; wait: (n: string, id: string) => unknown } }).__editor;
      e.doc.allNodes = [e.trigger, e.wait("Wait", "w1"), e.wait("Wait 2", "w2")];
      e.doc.connectionsBySourceNode = {
        Start: { main: [[{ node: "Wait", type: "main", index: 0 }]] },
        Wait: { main: [[{ node: "Wait 2", type: "main", index: 0 }]] },
      };
    });
    await expect.poll(() => pillSeconds(page), { timeout: 1_000, intervals: [50, 100, 100, 200] }).toBeGreaterThanOrEqual(10);

    // Removing the nodes lowers it again.
    await page.evaluate(() => {
      const e = (window as unknown as { __editor: { doc: Record<string, unknown>; trigger: unknown } }).__editor;
      e.doc.allNodes = [e.trigger];
      e.doc.connectionsBySourceNode = {};
    });
    await expect.poll(() => pillSeconds(page), { timeout: 1_000 }).toBeLessThan(1);

    // Nothing secret crossed the bridge.
    const messages = await page.evaluate(() => (window as unknown as { __messages: string[] }).__messages);
    expect(messages.length).toBeGreaterThan(0);
    for (const m of messages) {
      expect(m).not.toContain(SECRET);
      expect(m).not.toContain("cred-1");
    }
    await page.close();
  });

  test("the panel lists the nodes of the open workflow, not the demo", async () => {
    const page = await openEditor();
    await expect(pill(page)).toBeVisible({ timeout: 8_000 });
    await page.evaluate(() => {
      const e = (window as unknown as { __editor: { doc: Record<string, unknown>; trigger: unknown; wait: (n: string, id: string) => unknown } }).__editor;
      e.doc.allNodes = [e.trigger, e.wait("My Wait", "w1")];
      e.doc.connectionsBySourceNode = { Start: { main: [[{ node: "My Wait", type: "main", index: 0 }]] } };
    });
    await expect.poll(() => pillSeconds(page), { timeout: 2_000 }).toBeGreaterThanOrEqual(5);
    await pill(page).click();
    const panel = page.locator(`${HOST} .panel`);
    await expect(panel).toContainText("My Wait");
    await expect(panel).not.toContainText("Webhook");
    await expect(panel).not.toContainText("Claude Chat Model");
    await page.close();
  });

  test("an n8n version that was not tested shows a notice, never numbers", async () => {
    const page = await context.newPage();
    await page.addInitScript(() => {
      // Runs before the page: patch the fake store once it exists.
      document.addEventListener("DOMContentLoaded", () => {
        const e = (window as unknown as { __editor: { stores: Map<string, { versionCli?: string }> } }).__editor;
        e.stores.get("root")!.versionCli = "1.50.0";
      });
    });
    await page.goto(`${ORIGIN}/workflow/wf1`, { waitUntil: "load" });
    await expect(pill(page)).toContainText("Not tested on this version", { timeout: 8_000 });
    await expect(page.locator(`${HOST} .pill .num`)).toHaveCount(0);
    await pill(page).click();
    await expect(page.locator(`${HOST} .panel`)).toContainText("n8n 1.50.0");
    await page.close();
  });

  test("an editor whose workflow cannot be read shows 'Could not read workflow'", async () => {
    const page = await context.newPage();
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const e = (window as unknown as { __editor: { doc: Record<string, unknown> } }).__editor;
        e.doc.allNodes = { not: "a list" };
      });
    });
    await page.goto(`${ORIGIN}/workflow/wf1`, { waitUntil: "load" });
    // Within the 15 s grace time the pill stays hidden ("loading"); the notice follows.
    await expect(pill(page)).toContainText("Could not read workflow", { timeout: 25_000 });
    await expect(page.locator(`${HOST} .pill .num`)).toHaveCount(0);
    await page.close();
  });
});
