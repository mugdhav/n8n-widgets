// Author: Mugdha Vairagade
// Display of the real mock-workflow estimate in the pill and the panel's cost tiles (BUG-1).
// Components are plain functions of props, so they are expanded to text without a DOM.
import { describe, expect, it } from "vitest";
import { h, type ComponentChild, type VNode } from "preact";
import type { EstimateResult } from "@n8n-est/core";
import { MOCK_WORKFLOW_ID, mockWorkflow, runEstimate } from "../estimator";
import { createOverrideStore, memoryBackend } from "../storage";
import { tileTexts } from "./Panel";
import { Pill } from "./Pill";

/** Expand function components and collect the visible text, in order. */
function textOf(node: ComponentChild): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textOf);
  const v = node as VNode<Record<string, unknown>>;
  if (typeof v.type === "function") return textOf((v.type as (p: unknown) => ComponentChild)(v.props));
  return textOf(v.props.children as ComponentChild);
}

async function mockEstimate(): Promise<EstimateResult> {
  const store = createOverrideStore(memoryBackend());
  return runEstimate(mockWorkflow(), await store.loadLayers("example.app.n8n.cloud", MOCK_WORKFLOW_ID));
}

describe("mock workflow display", () => {
  it("the engine result is what the bug report says: $0 to $0.0015, incomplete", async () => {
    const { cost } = await mockEstimate();
    expect(cost!.min).toBe(0);
    expect(cost!.max).toBeCloseTo(0.001526, 6);
    expect(cost!.incomplete).toBe(true);
    expect(cost!.unknownNodes).toEqual(["HTTP Request", "Slack"]);
  });

  it("the pill shows a zero lower bound and the incomplete marker, no invented number", async () => {
    const e = await mockEstimate();
    const text = textOf(h(Pill, { time: e.time, cost: e.cost, open: false, onToggle: () => undefined })).join("|");
    expect(text).toContain("≥ $0.00");
    expect(text).not.toMatch(/\$1\b|1\.00/);
    expect(text).toContain("!");
    expect(text).toContain("≥ 1.1s");
  });

  it("the cost tab's tiles show Minimum as a zero floor and Maximum as a floor", async () => {
    const e = await mockEstimate();
    expect(tileTexts("cost", e.cost!)).toEqual({ min: "≥ $0.00", max: "≥ $0.0015" });
    expect(tileTexts("time", e.time!).min).toBe("≥ 1.1s");
  });
});
