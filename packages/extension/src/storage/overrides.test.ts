// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { resolveLayered } from "@n8n-est/core";
import { loadBundled, type PriceEntry } from "@n8n-est/pricing";
import { DEFAULT_FLOORS, type FloorEntry } from "@n8n-est/time";
import {
  ITEM_BUDGET,
  MAX_TIME_MS,
  SYNC_ITEM_QUOTA,
  StorageQuotaError,
  TOTAL_BUDGET,
  bundledDefaults,
  calibratedKey,
  createOverrideStore,
  itemBytes,
  memoryBackend,
  shardKey,
  type DefaultTables,
} from "./index";

const HOST = "acme.app.n8n.cloud";
const OTHER = "beta.app.n8n.cloud";
const HTTP = "n8n-nodes-base.httpRequest";
const SET = "n8n-nodes-base.set";
const fixed = (minMs: number, maxMs: number) => ({ rule: "fixed" as const, minMs, maxMs });

function setup(defaults?: DefaultTables) {
  const backend = memoryBackend();
  return { backend, store: createOverrideStore(backend, defaults) };
}

describe("override store", () => {
  it("default layer comes from DEFAULT_FLOORS and the bundled pricing", async () => {
    const { store } = setup();
    const l = await store.loadLayers(HOST, "wf1");
    expect(l.time.default).toEqual({ ...DEFAULT_FLOORS });
    expect(l.cost.default).toEqual(loadBundled().entries);
    expect(l.defaultChanged).toEqual({ time: [], cost: [] });
  });

  it("resolves node > workflow > user > calibrated > default", async () => {
    const { store } = setup();
    const r = async (wf: string) => resolveLayered((await store.loadLayers(HOST, wf)).time, "Fetch", HTTP);

    expect((await r("wf1"))?.source).toBe("default");
    await store.setCalibrated(HOST, "time", { [HTTP]: fixed(400, 900) });
    expect((await r("wf1"))?.source).toBe("calibrated");
    await store.setOverride(HOST, "time", "user", HTTP, fixed(500, 1000));
    expect((await r("wf1"))?.value.minMs).toBe(500);
    await store.setOverride(HOST, "time", "workflow", HTTP, fixed(600, 1000), { workflowId: "wf1" });
    expect((await r("wf1"))?.source).toBe("workflow");
    expect((await r("wf2"))?.source).toBe("user"); // other workflow is not affected
    await store.setOverride(HOST, "time", "node", HTTP, fixed(700, 1000), { workflowId: "wf1", nodeName: "Fetch" });
    const top = await r("wf1");
    expect(top?.source).toBe("node");
    expect(top?.value).toMatchObject({ minMs: 700, source: "node" });

    await store.resetOverride(HOST, "time", "node", HTTP, { workflowId: "wf1", nodeName: "Fetch" });
    expect((await r("wf1"))?.source).toBe("workflow");
    await store.resetOverride(HOST, "time", "workflow", HTTP, { workflowId: "wf1" });
    await store.resetOverride(HOST, "time", "user", HTTP);
    expect((await r("wf1"))?.source).toBe("calibrated");
  });

  it("cost overrides resolve the same way", async () => {
    const { store } = setup();
    const key = Object.keys(loadBundled().entries).find((k) => loadBundled().entries[k]?.rule === "perToken")!;
    const def = loadBundled().entries[key] as PriceEntry & { rule: "perToken" };
    await store.setOverride(HOST, "cost", "user", key, { ...def, inputPerMTok: 1.5 });
    const l = await store.loadLayers(HOST, "wf1");
    const res = resolveLayered(l.cost, "Agent", key);
    expect(res?.source).toBe("user");
    expect(res?.value).toMatchObject({ inputPerMTok: 1.5, source: "user" });
  });

  it("keeps hosts separate and lists them most recent first", async () => {
    const { store } = setup();
    await store.setOverride(HOST, "time", "user", HTTP, fixed(500, 1000));
    await store.touchHost(OTHER, Date.now() + 1000);
    const a = await store.loadLayers(HOST);
    const b = await store.loadLayers(OTHER);
    expect(a.time.user?.[HTTP]?.minMs).toBe(500);
    expect(b.time.user?.[HTTP]).toBeUndefined();
    expect((await store.listHosts()).map((h) => h.host)).toEqual([OTHER, HOST]);
    expect(JSON.parse(await store.exportJson(OTHER)).time).toEqual({});
  });

  it("normalises and validates hosts", async () => {
    const { store } = setup();
    await store.setOverride("ACME.app.n8n.cloud", "time", "user", HTTP, fixed(1, 2));
    expect((await store.loadLayers(HOST)).time.user?.[HTTP]).toBeDefined();
    await expect(store.loadLayers("https://x.com/a")).rejects.toThrow(/invalid host/);
  });

  it("shards a big table so no item exceeds 8 KB and the total stays under budget", async () => {
    const { store, backend } = setup();
    const timeKeys = Object.keys(DEFAULT_FLOORS);
    for (const k of timeKeys) {
      await store.setOverride(HOST, "time", "user", k, fixed(10, 20));
      for (let w = 0; w < 5; w++) {
        await store.setOverride(HOST, "time", "workflow", k, fixed(11, 21), { workflowId: `workflow${w}` });
      }
    }
    for (let n = 0; n < 40; n++) {
      await store.setOverride(HOST, "time", "node", HTTP, fixed(12, 22), { workflowId: "wfA", nodeName: `HTTP Request ${n}` });
    }
    const entries = loadBundled().entries;
    for (const [k, e] of Object.entries(entries).slice(0, 60)) {
      await store.setOverride(HOST, "cost", "user", k, e!);
    }
    const dump = backend.sync.dump();
    let total = 0;
    for (const [k, v] of Object.entries(dump)) {
      const b = itemBytes(k, v);
      expect(b, k).toBeLessThanOrEqual(SYNC_ITEM_QUOTA);
      total += b;
    }
    expect(total).toBeLessThanOrEqual(TOTAL_BUDGET);
    expect(Object.keys(dump).filter((k) => k.startsWith(`ov:${HOST}:time:`))).toHaveLength(timeKeys.length);
    const l = await store.loadLayers(HOST, "wfA");
    expect(Object.keys(l.time.node ?? {})).toHaveLength(40);
  });

  it("refuses a write that would push one item past the per-item budget", async () => {
    const { store, backend } = setup();
    let err: unknown;
    for (let n = 0; n < 1000 && !err; n++) {
      try {
        await store.setOverride(HOST, "time", "node", SET, { ...fixed(1, 2), note: "x".repeat(100) }, {
          workflowId: "wf1",
          nodeName: `Edit Fields ${n}`,
        });
      } catch (e) {
        err = e;
      }
    }
    expect(err).toBeInstanceOf(StorageQuotaError);
    const k = shardKey(HOST, "time", SET);
    expect(itemBytes(k, backend.sync.dump()[k])).toBeLessThanOrEqual(ITEM_BUDGET);
  });

  it("clamps values to sane ranges", async () => {
    const { store } = setup();
    const r = await store.setOverride(HOST, "time", "user", HTTP, fixed(-5, MAX_TIME_MS * 10));
    expect(r.clamped).toHaveLength(2);
    const e = (await store.loadLayers(HOST)).time.user?.[HTTP];
    expect(e).toMatchObject({ minMs: 0, maxMs: MAX_TIME_MS });

    const r2 = await store.setOverride(HOST, "time", "user", SET, fixed(500, 100));
    expect(r2.clamped[0]).toMatch(/max below min/);
    expect((await store.loadLayers(HOST)).time.user?.[SET]).toMatchObject({ minMs: 500, maxMs: 500 });

    const key = Object.keys(loadBundled().entries).find((k) => loadBundled().entries[k]?.rule === "perToken")!;
    const def = loadBundled().entries[key]!;
    const r3 = await store.setOverride(HOST, "cost", "user", key, { ...def, inputPerMTok: 1e9, outputPerMTok: -1 } as PriceEntry);
    expect(r3.clamped).toHaveLength(2);
    expect((await store.loadLayers(HOST)).cost.user?.[key]).toMatchObject({ inputPerMTok: 10_000, outputPerMTok: 0 });
  });

  it("rejects bad entries and keys", async () => {
    const { store } = setup();
    await expect(store.setOverride(HOST, "time", "user", HTTP, { rule: "nope", minMs: 1, maxMs: 2 } as never)).rejects.toThrow();
    await expect(store.setOverride(HOST, "time", "user", "bad key!", fixed(1, 2))).rejects.toThrow(/invalid time key/);
    await expect(store.setOverride(HOST, "time", "workflow", HTTP, fixed(1, 2))).rejects.toThrow(/workflowId/);
    await expect(store.setOverride(HOST, "cost", "user", "not-a-key", fixed(1, 2) as never)).rejects.toThrow();
  });

  it("reports defaultChanged when a newer release changes an overridden default", async () => {
    const v1: DefaultTables = { ...bundledDefaults(), time: { ...DEFAULT_FLOORS }, timeVersion: 1 };
    const backend = memoryBackend();
    const s1 = createOverrideStore(backend, v1);
    await s1.setOverride(HOST, "time", "user", HTTP, fixed(500, 1000));
    await s1.setOverride(HOST, "time", "user", SET, fixed(2, 3));
    expect((await s1.loadLayers(HOST)).defaultChanged.time).toEqual([]);

    const newHttp: FloorEntry = { ...DEFAULT_FLOORS[HTTP]!, minMs: 350 };
    const v2: DefaultTables = { ...v1, time: { ...DEFAULT_FLOORS, [HTTP]: newHttp }, timeVersion: 2 };
    const s2 = createOverrideStore(backend, v2);
    const l = await s2.loadLayers(HOST);
    expect(l.defaultChanged.time).toEqual([HTTP]); // SET's default did not change
    expect(l.time.user?.[HTTP]?.minMs).toBe(500); // override kept
    expect((await s2.listOverrides(HOST)).defaultChanged.time).toEqual([HTTP]);

    // Re-saving acknowledges the new default.
    await s2.setOverride(HOST, "time", "user", HTTP, fixed(500, 1000));
    expect((await s2.loadLayers(HOST)).defaultChanged.time).toEqual([]);
  });

  it("ignores malformed stored data instead of trusting it", async () => {
    const { store, backend } = setup();
    await backend.sync.set({ [shardKey(HOST, "time", HTTP)]: { user: { rule: "fixed", minMs: "x" }, tv: 1 } });
    await backend.local.set({ [calibratedKey(HOST, "time")]: { [SET]: { rule: "fixed", minMs: -1, maxMs: 5, evil: 1 } } });
    const l = await store.loadLayers(HOST);
    expect(l.time.user).toEqual({});
    expect(l.time.calibrated).toEqual({});
  });
});

describe("import / export", () => {
  it("round-trips through JSON into another host", async () => {
    const { store } = setup();
    await store.setOverride(HOST, "time", "user", HTTP, fixed(500, 1000));
    await store.setOverride(HOST, "time", "node", HTTP, fixed(1, 2), { workflowId: "wf1", nodeName: "Fetch" });
    const json = await store.exportJson(HOST);
    const res = await store.importJson(OTHER, json);
    expect(res).toMatchObject({ ok: true, written: 1 });
    expect(await store.listOverrides(OTHER)).toMatchObject({
      time: { [HTTP]: { user: fixed(500, 1000), node: { wf1: { Fetch: fixed(1, 2) } } } },
    });
  });

  it("rejects bad JSON, unknown fields and bad values, writing nothing", async () => {
    const { store, backend } = setup();
    const base = { format: "n8n-est-overrides", formatVersion: 1 };
    const bad: unknown[] = [
      "{ not json",
      "[]",
      JSON.stringify({ ...base, extra: 1 }),
      JSON.stringify({ ...base, time: { [HTTP]: { user: { ...fixed(1, 2), apiKey: "sk-1" } } } }),
      JSON.stringify({ ...base, time: { [HTTP]: { user: { rule: "magic", minMs: 1, maxMs: 2 } } } }),
      JSON.stringify({ ...base, time: { [HTTP]: { user: { rule: "fixed", minMs: "1", maxMs: 2 } } } }),
      JSON.stringify({ ...base, time: { "bad key!": { user: fixed(1, 2) } } }),
      JSON.stringify({ ...base, time: { [HTTP]: { everyone: fixed(1, 2) } } }),
      JSON.stringify({ ...base, cost: { "openai:gpt-x": { user: { rule: "perCall", pricePerCall: 1 } } } }),
      JSON.stringify({ format: "other", formatVersion: 1 }),
    ];
    for (const b of bad) {
      const r = await store.importJson(HOST, b);
      expect(r.ok, String(b)).toBe(false);
      if (!r.ok) expect(r.errors.length).toBeGreaterThan(0);
    }
    expect(backend.sync.dump()).toEqual({});
  });

  it("clamps imported values and reports them", async () => {
    const { store } = setup();
    const r = await store.importJson(HOST, {
      format: "n8n-est-overrides",
      formatVersion: 1,
      time: { [HTTP]: { user: fixed(-1, 1e12) } },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.clamped).toHaveLength(2);
    expect((await store.loadLayers(HOST)).time.user?.[HTTP]).toMatchObject({ minMs: 0, maxMs: MAX_TIME_MS });
  });
});
