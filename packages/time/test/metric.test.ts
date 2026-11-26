// Author: Mugdha Vairagade
// Unit tests for each time rule.

import { describe, expect, it } from "vitest";
import { buildGraph, estimate } from "@n8n-est/core";
import type { EvalContext, N8nNode, N8nWorkflow, NodeEvaluation } from "@n8n-est/core";
import { DEFAULT_FLOORS, TIME_TABLE_VERSION, createTimeMetric } from "../src/index.js";
import type { FloorTable } from "../src/index.js";

const T: FloorTable = {
  "n8n-nodes-base.manualTrigger": { rule: "fixed", minMs: 0, maxMs: 0, source: "default" },
  "n8n-nodes-base.set": { rule: "fixed", minMs: 10, maxMs: 100, source: "default" },
  "n8n-nodes-base.code": { rule: "perItem", minMs: 2, maxMs: 20, source: "default" },
  "n8n-nodes-base.wait": { rule: "fromParam", minMs: 0, maxMs: 0, source: "default" },
  "n8n-nodes-base.form": { rule: "fromParam", minMs: 5, maxMs: 50, source: "default" },
  "n8n-nodes-base.httpRequest": { rule: "fromParam", minMs: 300, maxMs: 300, source: "default" },
  "x.delay": { rule: "fromParam", minMs: 1, maxMs: 2, source: "default", param: "options.delay", unitMs: 1000 },
  "*": { rule: "fixed", minMs: 7, maxMs: 70, source: "default" },
};

function evalNode(
  node: Partial<N8nNode> & { type: string },
  opts: Parameters<typeof createTimeMetric>[0] = { table: T },
  items = { min: 1, max: 1 },
): NodeEvaluation {
  const n: N8nNode = { name: "N", ...node };
  const workflow: N8nWorkflow = { nodes: [n], connections: {} };
  const ctx: EvalContext = { workflow, graph: buildGraph(workflow), items, attachments: [], options: {} };
  return createTimeMetric(opts).evaluate(n, ctx);
}

describe("defaults", () => {
  it("is versioned and every default is labelled an assumption or exact", () => {
    expect(TIME_TABLE_VERSION).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_FLOORS["*"]).toBeDefined();
    for (const [k, e] of Object.entries(DEFAULT_FLOORS)) {
      expect(e!.source, k).toBe("default");
      if (k !== "n8n-nodes-base.wait") expect(e!.note, k).toMatch(/assumed, not measured/);
    }
    expect(DEFAULT_FLOORS["n8n-nodes-base.httpRequest"]!.minMs).toBe(300);
    expect(DEFAULT_FLOORS["@n8n/n8n-nodes-langchain.agent"]!.minMs).toBe(500);
  });

  it("works with no options", () => {
    const ev = evalNode({ type: "n8n-nodes-base.set" }, {});
    expect(ev).toMatchObject({ min: 1, max: 5, source: "default", rule: "fixed" });
  });
});

describe("rules", () => {
  it("fixed", () => {
    expect(evalNode({ type: "n8n-nodes-base.set" }, undefined, { min: 5, max: 9 })).toMatchObject({ min: 10, max: 100 });
  });

  it("perItem multiplies by items", () => {
    expect(evalNode({ type: "n8n-nodes-base.code" }, { table: T }, { min: 3, max: 10 })).toMatchObject({ min: 6, max: 200 });
  });

  it("generic fromParam reads param x unitMs", () => {
    expect(evalNode({ type: "x.delay", parameters: { options: { delay: 2 } } })).toMatchObject({ min: 2000, max: 2000 });
    expect(evalNode({ type: "x.delay", parameters: {} })).toMatchObject({ min: 1, max: 2, flags: [] });
    const ex = evalNode({ type: "x.delay", parameters: { options: { delay: "={{ $json.d }}" } } });
    expect(ex).toMatchObject({ min: 7, max: 70, flags: ["expression-unresolved"] });
  });

  it("unknown type uses '*' and flags unknown-type", () => {
    expect(evalNode({ type: "acme.thing" })).toMatchObject({ min: 7, max: 70, flags: ["unknown-type"], key: "*" });
  });

  it("disabled adds 0", () => {
    expect(evalNode({ type: "n8n-nodes-base.set", disabled: true })).toMatchObject({ min: 0, max: 0, flags: ["disabled"] });
  });
});

describe("layered lookup", () => {
  it("node > workflow > user > calibrated > default", () => {
    const e = (minMs: number) => ({ rule: "fixed" as const, minMs, maxMs: minMs, source: "user" as const });
    const type = "n8n-nodes-base.set";
    const full = { node: { N: e(1) }, workflow: { [type]: e(2) }, user: { [type]: e(3) }, calibrated: { [type]: e(4) }, default: T };
    expect(evalNode({ type }, { table: full })).toMatchObject({ min: 1, source: "node" });
    expect(evalNode({ type }, { table: { ...full, node: {} } })).toMatchObject({ min: 2, source: "workflow" });
    expect(evalNode({ type }, { table: { user: full.user, calibrated: full.calibrated, default: T } })).toMatchObject({ min: 3, source: "user" });
    expect(evalNode({ type }, { table: { calibrated: full.calibrated, default: T } })).toMatchObject({ min: 4, source: "calibrated" });
    expect(evalNode({ type }, { table: { default: T } })).toMatchObject({ min: 10, source: "default" });
  });

  it("a per-node override on an unknown type is not unknown", () => {
    const ev = evalNode({ type: "acme.thing" }, { table: { node: { N: { rule: "fixed", minMs: 3, maxMs: 4, source: "node" } }, default: T } });
    expect(ev).toMatchObject({ min: 3, max: 4, flags: [], source: "node" });
  });
});

describe("Wait", () => {
  const w = (parameters: Record<string, unknown>, typeVersion = 1.1) =>
    evalNode({ type: "n8n-nodes-base.wait", typeVersion, parameters });

  it("timeInterval is exact", () => {
    expect(w({ amount: 5, unit: "seconds" })).toMatchObject({ min: 5000, max: 5000, flags: [] });
    expect(w({ resume: "timeInterval", amount: 2, unit: "minutes" })).toMatchObject({ min: 120_000, max: 120_000 });
  });

  it("per-typeVersion defaults: v1 = 1 hour, v1.1+ = 5 seconds", () => {
    expect(w({}, 1)).toMatchObject({ min: 3_600_000, max: 3_600_000 });
    expect(w({}, 1.1)).toMatchObject({ min: 5000, max: 5000 });
    expect(w({}, 1.2)).toMatchObject({ min: 5000, max: 5000 });
    expect(evalNode({ type: "n8n-nodes-base.wait" })).toMatchObject({ min: 3_600_000 });
  });

  it("expression amount or unit gives the fallback floor", () => {
    expect(w({ amount: "={{ $json.delay }}", unit: "seconds" })).toMatchObject({ min: 7, max: 70, flags: ["expression-unresolved"] });
    expect(w({ amount: 3, unit: "={{ $json.u }}" })).toMatchObject({ flags: ["expression-unresolved"] });
    const custom = evalNode(
      { type: "n8n-nodes-base.wait", typeVersion: 1.1, parameters: { amount: "={{1}}" } },
      { table: T, settings: { expressionFallback: { minMs: 100, maxMs: 1000 } } },
    );
    expect(custom).toMatchObject({ min: 100, max: 1000 });
  });

  it("specificTime is not resolved statically", () => {
    expect(w({ resume: "specificTime", dateTime: "2030-01-01T00:00:00" })).toMatchObject({ min: 7, max: 70, flags: ["expression-unresolved"] });
  });

  it("webhook / form resume is human-in-the-loop", () => {
    for (const resume of ["webhook", "form"]) {
      expect(w({ resume })).toMatchObject({ min: 0, max: Infinity, flags: ["human-in-the-loop"] });
    }
  });

  it("literal limitWaitTime bounds the max", () => {
    expect(w({ resume: "webhook", limitWaitTime: true, resumeAmount: 10, resumeUnit: "minutes" })).toMatchObject({ min: 0, max: 600_000, flags: ["human-in-the-loop"] });
    // n8n defaults: limitType afterTimeInterval, resumeAmount 1, resumeUnit hours.
    expect(w({ resume: "form", limitWaitTime: true })).toMatchObject({ max: 3_600_000 });
    expect(w({ resume: "form", limitWaitTime: true, limitType: "atSpecifiedTime", maxDateAndTime: "2030-01-01" })).toMatchObject({ max: Infinity, flags: ["human-in-the-loop"] });
  });

  it("expression limit keeps max unbounded and flags it", () => {
    const ev = w({ resume: "form", limitWaitTime: true, resumeAmount: "={{ $json.s }}", resumeUnit: "seconds" });
    expect(ev).toMatchObject({ min: 0, max: Infinity });
    expect(ev.flags).toEqual(["human-in-the-loop", "expression-unresolved"]);
  });
});

describe("Form", () => {
  it("completion page uses the floor", () => {
    expect(evalNode({ type: "n8n-nodes-base.form", parameters: { operation: "completion" } })).toMatchObject({ min: 5, max: 50, flags: [] });
  });
  it("any other page is human-in-the-loop", () => {
    expect(evalNode({ type: "n8n-nodes-base.form", parameters: {} })).toMatchObject({ min: 0, max: Infinity, flags: ["human-in-the-loop"] });
  });
});

describe("HTTP Request and retries", () => {
  const h = (node: Partial<N8nNode>, settings = {}) =>
    evalNode({ type: "n8n-nodes-base.httpRequest", ...node }, { table: T, settings });

  it("no retry: max = timeout", () => {
    expect(h({ parameters: { options: { timeout: 2000 } } })).toMatchObject({ min: 300, max: 2000 });
  });

  it("default timeout when absent", () => {
    expect(h({ parameters: {} })).toMatchObject({ min: 300, max: 300_000 });
    expect(h({ parameters: {} }, { httpDefaultTimeoutMs: 10_000 })).toMatchObject({ max: 10_000 });
  });

  it("expression timeout: default timeout, flagged", () => {
    expect(h({ parameters: { options: { timeout: "={{ $json.t }}" } } }, { httpDefaultTimeoutMs: 10_000 })).toMatchObject({
      min: 300,
      max: 10_000,
      flags: ["expression-unresolved"],
    });
  });

  it("retries raise only the max", () => {
    const ev = h({ parameters: { options: { timeout: 10_000 } }, retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 });
    expect(ev).toMatchObject({ min: 300, max: 32_000 });
  });

  it("retry defaults 3 tries / 1000 ms when retryOnFail is on", () => {
    expect(h({ parameters: { options: { timeout: 1000 } }, retryOnFail: true })).toMatchObject({ max: 3 * 1000 + 2 * 1000 });
  });

  it("maxTries without retryOnFail is ignored", () => {
    expect(h({ parameters: { options: { timeout: 1000 } }, maxTries: 5 })).toMatchObject({ max: 1000 });
  });

  it("retries apply to any node type", () => {
    expect(evalNode({ type: "n8n-nodes-base.set", retryOnFail: true, maxTries: 2, waitBetweenTries: 500 })).toMatchObject({ min: 10, max: 2 * 100 + 500 });
  });
});

describe("in the engine", () => {
  it("sub-nodes add 0; the parent floor covers the call", () => {
    const wf: N8nWorkflow = {
      nodes: [
        { name: "Start", type: "n8n-nodes-base.manualTrigger" },
        { name: "Chain", type: "@n8n/n8n-nodes-langchain.chainLlm" },
        { name: "Model", type: "@n8n/n8n-nodes-langchain.lmChatOpenAi" },
      ],
      connections: {
        Start: { main: [[{ node: "Chain", type: "main", index: 0 }]] },
        Model: { ai_languageModel: [[{ node: "Chain", type: "ai_languageModel", index: 0 }]] },
      },
    };
    const t = estimate(wf, [createTimeMetric()]).time!;
    expect(t.min).toBe(500);
    expect(t.unknownNodes).toEqual([]);
    expect(t.perNode.Model).toBeUndefined();
  });

  it("the metric itself returns 0 for an attached sub-node", () => {
    const model: N8nNode = { name: "Model", type: "acme.model" };
    const workflow: N8nWorkflow = {
      nodes: [{ name: "Chain", type: "@n8n/n8n-nodes-langchain.chainLlm" }, model],
      connections: { Model: { ai_languageModel: [[{ node: "Chain", type: "ai_languageModel", index: 0 }]] } },
    };
    const ctx: EvalContext = { workflow, graph: buildGraph(workflow), items: { min: 1, max: 1 }, attachments: [], options: {} };
    expect(createTimeMetric().evaluate(model, ctx)).toMatchObject({ min: 0, max: 0, flags: [] });
  });

  it("perItem inside the engine uses item counts from pinned data", () => {
    const wf: N8nWorkflow = {
      nodes: [
        { name: "Start", type: "n8n-nodes-base.manualTrigger" },
        { name: "Code", type: "n8n-nodes-base.code" },
      ],
      connections: { Start: { main: [[{ node: "Code", type: "main", index: 0 }]] } },
      pinData: { Start: [{}, {}, {}, {}] },
    };
    const t = estimate(wf, [createTimeMetric({ table: T })]).time!;
    expect(t).toMatchObject({ min: 8, max: 80 });
  });
});
