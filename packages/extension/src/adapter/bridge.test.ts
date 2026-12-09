// Author: Mugdha Vairagade
// The page reader, the message bridge and the live source working together, on a fake window.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOverrideStore, memoryBackend } from "../storage";
import { LiveWorkflowSource } from "../estimator/live";
import { createEstimator } from "../estimator/controller";
import { createBridgeClient } from "./bridge-client";
import { GRACE_MS, POLL_MS, startPageReader } from "./page-reader";
import { parseEnvelope } from "./wire-schema";
import { editorNodes, pinia355, wireWorkflow } from "./test-support";
import { BRIDGE_CHANNEL, type ReadResult } from "./wire";

const ORIGIN = "https://example.app.n8n.cloud";
type Listener = (e: MessageEvent) => void;

/** A fake `window`: postMessage delivers asynchronously to its own message listeners, like the real one. */
class FakeWindow {
  href = `${ORIGIN}/workflow/abc`;
  pinia: unknown = pinia355();
  posted: unknown[] = [];
  private listeners = new Set<Listener>();
  get location() {
    return { href: this.href, origin: ORIGIN };
  }
  get document() {
    const read = () => this.pinia;
    const app = { __vue_app__: { config: { globalProperties: { get $pinia() { return read(); } } } } };
    return { querySelector: (sel: string) => (sel === "#app" ? app : null) };
  }
  postMessage(data: unknown, targetOrigin: string): void {
    this.posted.push({ data, targetOrigin });
    queueMicrotask(() => this.deliver(data, this, ORIGIN));
  }
  addEventListener(_t: "message", l: Listener): void {
    this.listeners.add(l);
  }
  removeEventListener(_t: "message", l: Listener): void {
    this.listeners.delete(l);
  }
  /** Deliver a message as if `source` posted it from `origin`. */
  deliver(data: unknown, source: unknown, origin: string): void {
    for (const l of [...this.listeners]) l({ data, source, origin } as unknown as MessageEvent);
  }
  get listenerCount(): number {
    return this.listeners.size;
  }
}

const snapshots = (w: FakeWindow): ReadResult[] =>
  w.posted
    .map((p) => (p as { data: { from?: string; payload?: { type?: string; result?: ReadResult } } }).data)
    .filter((d) => d.from === "page" && d.payload?.type === "snapshot")
    .map((d) => d.payload!.result!);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("page reader", () => {
  it("posts once, then only when the workflow changes, to its own origin", async () => {
    const w = new FakeWindow();
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(snapshots(w)).toHaveLength(1);
    expect(snapshots(w)[0]!.status).toBe("ok");
    expect((w.posted[0] as { targetOrigin: string }).targetOrigin).toBe(ORIGIN);

    (w.pinia as ReturnType<typeof pinia355>)._s.get("workflowDocuments/wf-abc123@latest")!.allNodes = editorNodes(9);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w)).toHaveLength(2);
    r.stop();
    expect(w.listenerCount).toBe(0);
  });

  it("stays quiet outside the editor", async () => {
    const w = new FakeWindow();
    w.href = `${ORIGIN}/home/workflows`;
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(w.posted).toHaveLength(0);
    r.stop();
  });

  it("an unreadable editor is 'loading' while it boots, then 'cannot read'", async () => {
    const w = new FakeWindow();
    w.pinia = undefined;
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w).at(-1)).toEqual({ status: "loading" });
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(snapshots(w).at(-1)).toEqual({ status: "unsupported", reason: "no-editor-state" });
    r.stop();
  });

  it("a workflow that stays 'not loaded' past the grace time becomes 'cannot read'", async () => {
    const w = new FakeWindow();
    w.pinia = pinia355({ hydrated: false });
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w).at(-1)).toEqual({ status: "loading" });
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(snapshots(w).at(-1)).toEqual({ status: "unsupported", reason: "shape-changed" });
    r.stop();
  });

  it("an untested version is reported at once, even while booting", async () => {
    const w = new FakeWindow();
    w.pinia = pinia355({ version: "4.0.0" });
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w).at(-1)).toEqual({ status: "unsupported", reason: "version-untested", n8nVersion: "4.0.0" });
    r.stop();
  });

  it("never throws when the stores misbehave", async () => {
    const w = new FakeWindow();
    w.pinia = { get _s(): never { throw new Error("boom"); } };
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w).at(-1)!.status).not.toBe("ok");
    r.stop();
  });

  it("answers a request from its own window and origin, and ignores forged ones", async () => {
    const w = new FakeWindow();
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    const before = snapshots(w).length;
    const req = { channel: BRIDGE_CHANNEL, from: "content", payload: { type: "request" } };
    w.deliver(req, {}, ORIGIN); // other window
    w.deliver(req, w, "https://evil.example"); // other origin
    w.deliver({ ...req, channel: "other" }, w, ORIGIN); // other channel
    w.deliver({ ...req, from: "page" }, w, ORIGIN); // wrong direction
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshots(w)).toHaveLength(before);
    w.deliver(req, w, ORIGIN);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshots(w)).toHaveLength(before + 1);
    r.stop();
  });

  it("navigating to another workflow reposts", async () => {
    const w = new FakeWindow();
    const r = startPageReader(w);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    const n = snapshots(w).length;
    w.href = `${ORIGIN}/workflow/def`;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(snapshots(w)).toHaveLength(n + 1);
    r.stop();
  });
});

describe("bridge client", () => {
  const okSnapshot = (n = 5) => ({
    channel: BRIDGE_CHANNEL,
    from: "page",
    payload: { type: "snapshot", result: { status: "ok", n8nVersion: "3.5.5", support: "primary", workflow: wireWorkflow(n) } },
  });

  it("accepts a valid snapshot from the same window and origin", () => {
    const w = new FakeWindow();
    const c = createBridgeClient(w);
    const cb = vi.fn();
    c.subscribe(cb);
    w.deliver(okSnapshot(), w, ORIGIN);
    expect(c.latest()?.status).toBe("ok");
    expect(cb).toHaveBeenCalledTimes(1);
    w.deliver(okSnapshot(), w, ORIGIN); // identical: no second notification
    expect(cb).toHaveBeenCalledTimes(1);
    w.deliver(okSnapshot(6), w, ORIGIN);
    expect(cb).toHaveBeenCalledTimes(2);
    c.dispose();
  });

  it("drops messages from another window, another origin, another channel, or with a bad shape", () => {
    const w = new FakeWindow();
    const c = createBridgeClient(w);
    w.deliver(okSnapshot(), {}, ORIGIN);
    w.deliver(okSnapshot(), w, "https://evil.example");
    w.deliver({ ...okSnapshot(), channel: "x" }, w, ORIGIN);
    w.deliver({ ...okSnapshot(), from: "content" }, w, ORIGIN);
    w.deliver({ channel: BRIDGE_CHANNEL, from: "page", payload: { type: "snapshot", result: { status: "ok" } } }, w, ORIGIN);
    w.deliver("garbage", w, ORIGIN);
    w.deliver(null, w, ORIGIN);
    expect(c.latest()).toBeUndefined();
    c.dispose();
  });

  it("asks for the state until the first answer, and waitForFirst times out", async () => {
    const w = new FakeWindow();
    const c = createBridgeClient(w);
    await vi.advanceTimersByTimeAsync(1600);
    const requests = w.posted.filter((p) => (p as { data: { from: string } }).data.from === "content");
    expect(requests.length).toBeGreaterThanOrEqual(3);
    const timedOut = c.waitForFirst(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await timedOut).toBeUndefined();
    const pending = c.waitForFirst(10_000);
    w.deliver(okSnapshot(), w, ORIGIN);
    expect((await pending)?.status).toBe("ok");
    c.dispose();
  });

  it("strips credential fields other than the name, and unknown node fields", () => {
    const dirty = okSnapshot();
    (dirty.payload.result.workflow.nodes[1] as unknown as Record<string, unknown>).credentials = {
      openAiApi: { name: "Mine", id: "cred-ID-9", apiKey: "sk-LEAK" },
    };
    (dirty.payload.result.workflow.nodes[1] as unknown as Record<string, unknown>).extra = "x";
    const parsed = parseEnvelope(dirty);
    expect(parsed?.from).toBe("page");
    const text = JSON.stringify(parsed);
    expect(text).not.toContain("sk-LEAK");
    expect(text).not.toContain("cred-ID-9");
    expect(text).not.toContain("extra");
    expect(text).toContain('"openAiApi":{"name":"Mine"}');
  });
});

describe("live path: page reader -> bridge -> live source -> estimator", () => {
  it("adding a Wait 5 s node raises the estimate, and removing it lowers it again", async () => {
    const w = new FakeWindow();
    const doc = () => (w.pinia as ReturnType<typeof pinia355>)._s.get("workflowDocuments/wf-abc123@latest")!;
    // Start with a workflow that has no Wait node.
    doc().allNodes = [editorNodes()[0]!];
    doc().connectionsBySourceNode = {};
    const reader = startPageReader(w);
    const client = createBridgeClient(w);
    const est = createEstimator({ source: new LiveWorkflowSource(client), store: createOverrideStore(memoryBackend()), host: "example.app.n8n.cloud" });
    const first = est.start();
    await vi.advanceTimersByTimeAsync(10);
    await first;
    expect(est.getState().status).toBe("ready");
    const base = est.getState().result!.time!.min;
    expect(est.getState().workflowId).toBe("wf-abc123");

    // The user adds a Wait node (5 s) behind the trigger.
    doc().allNodes = editorNodes().slice(0, 2);
    doc().connectionsBySourceNode = { "When clicking 'Execute workflow'": { main: [[{ node: "Wait", type: "main", index: 0 }]] } };
    // Poll (250 ms) + debounce (300 ms) + compute: well inside 1 s.
    await vi.advanceTimersByTimeAsync(POLL_MS + 300 + 50);
    expect(est.getState().result!.time!.min - base).toBeGreaterThanOrEqual(5000);

    // Removing it again.
    doc().allNodes = [editorNodes()[0]!];
    doc().connectionsBySourceNode = {};
    await vi.advanceTimersByTimeAsync(POLL_MS + 300 + 50);
    expect(est.getState().result!.time!.min).toBe(base);
    est.stop();
    client.dispose();
    reader.stop();
  });

  it("an untested version shows the notice and no numbers; it recovers when readable", async () => {
    const w = new FakeWindow();
    w.pinia = pinia355({ version: "1.50.0" });
    const reader = startPageReader(w);
    const client = createBridgeClient(w);
    const est = createEstimator({ source: new LiveWorkflowSource(client), store: createOverrideStore(memoryBackend()), host: "example.app.n8n.cloud" });
    const first = est.start();
    await vi.advanceTimersByTimeAsync(10);
    await first;
    const s = est.getState();
    expect(s.status).toBe("unsupported");
    expect(s.result).toBeUndefined();
    expect(s.unsupported).toMatchObject({ reason: "version-untested", n8nVersion: "1.50.0", title: "Not tested on this version" });

    w.pinia = pinia355();
    await vi.advanceTimersByTimeAsync(POLL_MS + 300 + 50);
    expect(est.getState().status).toBe("ready");
    est.stop();
    client.dispose();
    reader.stop();
  });

  it("a page reader that never answers gives 'could not read workflow'", async () => {
    const w = new FakeWindow();
    const client = createBridgeClient(w);
    const est = createEstimator({ source: new LiveWorkflowSource(client, 1000), store: createOverrideStore(memoryBackend()), host: "example.app.n8n.cloud" });
    const first = est.start();
    await vi.advanceTimersByTimeAsync(1100);
    await first;
    expect(est.getState().status).toBe("unsupported");
    expect(est.getState().unsupported?.title).toBe("Could not read workflow");
    expect(est.getState().result).toBeUndefined();
    est.stop();
    client.dispose();
  });

  it("a new, empty workflow is a ready estimate, not an error", async () => {
    const w = new FakeWindow();
    w.pinia = pinia355({ nodes: [], connections: {}, name: "My workflow" });
    const reader = startPageReader(w);
    const client = createBridgeClient(w);
    const est = createEstimator({ source: new LiveWorkflowSource(client), store: createOverrideStore(memoryBackend()), host: "example.app.n8n.cloud" });
    const first = est.start();
    await vi.advanceTimersByTimeAsync(10);
    await first;
    expect(est.getState().status).toBe("ready");
    expect(est.getState().result!.time!.min).toBe(0);
    est.stop();
    client.dispose();
    reader.stop();
  });

  it("an editor still loading shows nothing (no numbers, no error)", async () => {
    const w = new FakeWindow();
    w.pinia = pinia355({ hydrated: false });
    const reader = startPageReader(w);
    const client = createBridgeClient(w);
    const est = createEstimator({ source: new LiveWorkflowSource(client), store: createOverrideStore(memoryBackend()), host: "example.app.n8n.cloud" });
    const first = est.start();
    await vi.advanceTimersByTimeAsync(10);
    await first;
    expect(est.getState().status).toBe("empty");
    expect(est.getState().result).toBeUndefined();
    est.stop();
    client.dispose();
    reader.stop();
  });
});
