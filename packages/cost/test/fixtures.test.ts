// Author: Mugdha Vairagade
// Runs every fixture with an expected file through core.estimate with the cost metric.
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { estimate, type EstimateOptions } from "@n8n-est/core";
import { createCostMetric } from "../src/index.js";
import { detectStub } from "./detect-stub.js";
import {
  FIXTURES,
  fixtureIndex,
  loadWorkflow,
  readJson,
  testPriceTable,
  testPrices,
  type Expected,
  type ExpectedCost,
  type ExpectedOptions,
} from "./fixtures-load.js";

const metric = createCostMetric({
  prices: testPriceTable(),
  detect: detectStub,
  charsPerToken: testPrices.settings.charsPerToken,
  defaultMaxOutputTokens: testPrices.settings.defaultMaxOutputTokens,
});

/**
 * Fixtures whose expected cost cannot be met by the cost metric alone. Each needs a change
 * outside packages/cost (see the reason). Their numeric totals are still checked below.
 */
const KNOWN_GAPS: Record<string, string> = {
  "synthetic/16-mcp-tool.json":
    "core gap: the engine never evaluates ai_* sub-nodes, so the unpriced MCP Client sub-node cannot appear in unknownNodes or set incomplete; the cost metric flags the parent (Research Agent) instead",
  "synthetic/13-subworkflow.json#withoutResolver":
    "suspected fixture error: core adds subworkflow-unresolved to Run Child for every metric (the child's cost is unknown too), so cost unknownNodes is [Run Child], as for time; the expected file says []",
  "synthetic/14-subworkflow-cycle.json":
    "pending W2-F4: core now lifts the child's cycle flag onto Call B for every metric, so cost unknownNodes is [Call B]; the expected file says []",
  "synthetic/14b-subworkflow-cycle-child.json":
    "pending W2-F4: core now lifts the child's cycle flag onto Call A for every metric, so cost unknownNodes is [Call A]; the expected file says []",
};

function checkCase(id: string, file: string, exp: ExpectedCost, o: ExpectedOptions | undefined): void {
  const gap = KNOWN_GAPS[id];
  if (gap) {
    it.skip(`${id} (${gap})`, () => check(file, exp, o));
    it(`${id}: cost min / max only (known gap: ${gap.split(":")[0]})`, () => check(file, exp, o, true));
  } else {
    it(id, () => check(file, exp, o));
  }
}

function toOptions(o: ExpectedOptions | undefined, baseDir: string): EstimateOptions {
  const subs = o?.subworkflows ?? {};
  const opts: EstimateOptions = { assumedItems: o?.assumedItems ?? 1 };
  if (Object.keys(subs).length > 0) {
    opts.resolveSubworkflow = (id) => (subs[id] ? loadWorkflow(join(baseDir, subs[id])) : undefined);
  }
  return opts;
}

function check(file: string, exp: ExpectedCost, o: ExpectedOptions | undefined, totalsOnly = false): void {
  const path = join(FIXTURES, file);
  const r = estimate(loadWorkflow(path), [metric], toOptions(o, dirname(path))).cost!;
  expect(Math.abs(r.min - exp.min), `min ${r.min} vs ${exp.min}`).toBeLessThan(1e-9);
  expect(Math.abs(r.max - exp.max), `max ${r.max} vs ${exp.max}`).toBeLessThan(1e-9);
  if (totalsOnly) return;
  expect([...r.unknownNodes].sort()).toEqual([...exp.unknownNodes].sort());
  expect(r.incomplete).toBe(exp.incomplete);
  for (const [node, flags] of Object.entries(exp.flags ?? {})) {
    expect(r.perNode[node], `node ${node}`).toBeDefined();
    expect(r.perNode[node]!.flags).toEqual(expect.arrayContaining(flags));
  }
}

describe("cost fixtures", () => {
  for (const entry of fixtureIndex()) {
    if (!entry.expected) continue;
    const exp = readJson<Expected>(join(FIXTURES, entry.expected));
    checkCase(entry.file, entry.file, exp.cost, exp.options);
    for (const [name, v] of Object.entries(exp._variants ?? {})) {
      if (v.cost) checkCase(`${entry.file}#${name}`, entry.file, v.cost, v.options);
    }
  }
});

describe("fixture 16 current behaviour", () => {
  it("flags the agent that carries the unpriced MCP tool, without excluding the model cost", () => {
    const r = estimate(loadWorkflow(join(FIXTURES, "synthetic/16-mcp-tool.json")), [metric]).cost!;
    const agent = r.perNode["Research Agent"]!;
    expect(agent.flags).toEqual(expect.arrayContaining(["approximate", "unknown-price"]));
    expect(agent.excluded).toBeFalsy();
    expect(r.unknownNodes).toEqual(["Research Agent"]);
  });
});
