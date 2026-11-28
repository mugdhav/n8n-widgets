// Author: Mugdha Vairagade
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { estimate, type N8nWorkflow } from "@n8n-est/core";
import { createCostMetric } from "@n8n-est/cost";
import { createTimeMetric } from "@n8n-est/time";
import { detectProvider } from "../adapter";
import { createOverrideStore, memoryBackend, type OverrideStore } from "../storage";
import {
  MOCK_WORKFLOW_ID,
  MockWorkflowSource,
  STORE_SCOPE,
  buildEntry,
  createEstimator,
  editTarget,
  mockWorkflow,
  runEstimate,
  type Estimator,
  type WorkflowSource,
} from ".";

const HOST = "example.app.n8n.cloud";

function fixture(name: string): N8nWorkflow {
  return JSON.parse(readFileSync(new URL(`../../../../fixtures/synthetic/${name}.json`, import.meta.url), "utf8"));
}

function setup(source: WorkflowSource = new MockWorkflowSource(), debounceMs?: number) {
  const store = createOverrideStore(memoryBackend());
  const est = createEstimator({ source, store, host: HOST, ...(debounceMs !== undefined ? { debounceMs } : {}) });
  return { store, est };
}

/** Save the typed value for one node through the panel's edit model, as the Save button does. */
async function saveFromPanel(est: Estimator, metric: "time" | "cost", node: string, draft: Record<string, string>, scope: "node" | "workflow" | "type") {
  const s = est.getState();
  const t = editTarget(metric, s.result![metric]!.perNode[node]!, s.layers!);
  const built = buildEntry(t, draft);
  if (!built.ok) throw new Error(built.error);
  return est.save({ metric, scope: STORE_SCOPE[scope], key: t.key, nodeName: t.nodeName, entry: built.entry });
}

describe("runEstimate", () => {
  it.each(["10-llm-openai", "05-if-branches", "07-loop-10", "08-unknown-node"])("%s matches core + metrics directly", async (name) => {
    const wf = fixture(name);
    const store = createOverrideStore(memoryBackend());
    const layers = await store.loadLayers(HOST, wf.id);
    const direct = estimate(wf, [
      createTimeMetric({ table: layers.time }),
      createCostMetric({ prices: layers.cost, detect: detectProvider }),
    ]);
    expect(runEstimate(wf, layers)).toEqual(direct);
  });

  it("the mock workflow estimates every node, with the AI Agent priced", async () => {
    const store = createOverrideStore(memoryBackend());
    const r = runEstimate(mockWorkflow(), await store.loadLayers(HOST, MOCK_WORKFLOW_ID));
    expect(Object.keys(r.time!.perNode)).toEqual(
      expect.arrayContaining(["Webhook", "HTTP Request", "IF", "AI Agent", "Wait (long branch)", "Slack"]),
    );
    expect(r.time!.perNode["Wait (long branch)"]!.min).toBe(5000);
    expect(r.cost!.perNode["AI Agent"]!.key).toBe("anthropic:claude-haiku-4-5");
    expect(r.cost!.perNode["AI Agent"]!.min).toBeGreaterThan(0);
  });
});

describe("estimator edits", () => {
  it("save at node scope changes only that node", async () => {
    const wf = mockWorkflow();
    // A second HTTP Request of the same type must keep its default.
    wf.nodes.push({ ...wf.nodes[1]!, name: "HTTP Request 2", position: [220, 200] });
    wf.connections["Webhook"]!.main![0]!.push({ node: "HTTP Request 2", type: "main", index: 0 });
    const { est } = setup(new MockWorkflowSource(wf));
    await est.start();
    const before = est.getState().result!.time!;

    const res = await saveFromPanel(est, "time", "HTTP Request", { minMs: "750" }, "node");
    expect(res.clamped).toEqual([]);
    const after = est.getState().result!.time!;
    expect(after.perNode["HTTP Request"]!.min).toBe(750);
    expect(after.perNode["HTTP Request"]!.source).toBe("node");
    for (const name of Object.keys(before.perNode)) {
      if (name === "HTTP Request") continue;
      expect(after.perNode[name], name).toEqual(before.perNode[name]);
    }
  });

  it("reset restores the default", async () => {
    const { est } = setup();
    await est.start();
    const before = est.getState().result!;
    await saveFromPanel(est, "time", "Slack", { minMs: "2000" }, "type");
    expect(est.getState().result!.time!.perNode.Slack!.source).toBe("user");
    await est.reset({ metric: "time", scope: "user", key: "n8n-nodes-base.slack", nodeName: "Slack" });
    expect(est.getState().result).toEqual(before);
  });

  it("price edit at node scope, then reset", async () => {
    const { est } = setup();
    await est.start();
    const before = est.getState().result!.cost!;
    const t = editTarget("cost", before.perNode["AI Agent"]!, est.getState().layers!);
    expect(t.fields.map((f) => f.field)).toEqual(expect.arrayContaining(["inputPerMTok", "outputPerMTok"]));
    const draft = Object.fromEntries(t.fields.map((f) => [f.field, String(Number(f.value) * 10)]));
    await saveFromPanel(est, "cost", "AI Agent", draft, "node");
    const after = est.getState().result!.cost!.perNode["AI Agent"]!;
    expect(after.source).toBe("node");
    expect(after.min).toBeCloseTo(before.perNode["AI Agent"]!.min * 10, 12);
    await est.reset({ metric: "cost", scope: "node", key: t.key, nodeName: "AI Agent" });
    expect(est.getState().result!.cost).toEqual(before);
  });

  it("unknown price gets a node-saveable entry", async () => {
    const { est } = setup();
    await est.start();
    const http = est.getState().result!.cost!.perNode["HTTP Request"]!;
    expect(http.excluded).toBe(true);
    await saveFromPanel(est, "cost", "HTTP Request", { pricePerCall: "0.002" }, "node");
    const after = est.getState().result!.cost!.perNode["HTTP Request"]!;
    expect(after.excluded).toBeFalsy();
    expect(after.min).toBeCloseTo(0.002, 12);
  });

  it("reports clamping", async () => {
    const { est } = setup();
    await est.start();
    const res = await saveFromPanel(est, "time", "IF", { minMs: String(10 * 24 * 3600 * 1000) }, "node");
    expect(res.clamped.length).toBeGreaterThan(0);
  });

  it("node scope without a workflow id is refused", async () => {
    const { est } = setup({ get: async () => ({ workflow: mockWorkflow() }), subscribe: () => () => undefined });
    await est.start();
    await expect(saveFromPanel(est, "time", "IF", { minMs: "10" }, "node")).rejects.toThrow(/workflow/);
  });
});

describe("debounce", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces changes within 300 ms into one recompute", async () => {
    vi.useFakeTimers();
    const source = new MockWorkflowSource();
    const get = vi.spyOn(source, "get");
    const store: OverrideStore = createOverrideStore(memoryBackend());
    const loadLayers = vi.spyOn(store, "loadLayers");
    const est = createEstimator({ source, store, host: HOST });
    await est.start();
    expect(get).toHaveBeenCalledTimes(1);

    const wf = mockWorkflow();
    for (let i = 0; i < 5; i++) {
      wf.nodes[5]!.parameters = { amount: 6 + i, unit: "seconds" };
      source.set(structuredClone(wf));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(get).toHaveBeenCalledTimes(2);
    expect(loadLayers).toHaveBeenCalledTimes(2);
    expect(est.getState().result!.time!.perNode["Wait (long branch)"]!.min).toBe(10_000);

    est.stop();
    source.set(mockWorkflow());
    await vi.advanceTimersByTimeAsync(1000);
    expect(get).toHaveBeenCalledTimes(2);
  });
});
