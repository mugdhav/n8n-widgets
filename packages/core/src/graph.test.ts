import { describe, expect, it } from "vitest";
import { buildGraph, isExpression, topologicalOrder } from "./index.js";
import { wf } from "../test/helpers.js";

describe("buildGraph", () => {
  it("separates main edges from sub-node attachments", () => {
    const g = buildGraph(
      wf(
        ["Trigger", { name: "Agent", type: "@n8n/n8n-nodes-langchain.agent" }, "Model", "Tool", "Out"],
        [
          ["Trigger", "Agent"],
          ["Agent", "Out"],
          ["Model", "Agent", 0, "ai_languageModel"],
          ["Tool", "Agent", 0, "ai_tool"],
        ],
      ),
    );
    expect(g.attachments.get("Agent")).toEqual(["Model", "Tool"]);
    expect(g.roots).toEqual(["Trigger"]);
    expect(g.out.get("Model")).toEqual([]);
    expect(g.in.get("Agent")!.map((e) => e.from)).toEqual(["Trigger"]);
  });

  it("removes loop back-edges and records them", () => {
    const g = buildGraph(
      wf(
        ["T", { name: "Loop", type: "n8n-nodes-base.splitInBatches", typeVersion: 3 }, "Body", "Done"],
        [
          ["T", "Loop"],
          ["Loop", "Done", 0],
          ["Loop", "Body", 1],
          ["Body", "Loop"],
        ],
      ),
    );
    expect(g.backEdges).toEqual([{ from: "Body", to: "Loop", outputIndex: 0, type: "main" }]);
    expect(topologicalOrder(g)).toEqual(["T", "Loop", "Done", "Body"]);
  });

  it("drops sticky notes", () => {
    const g = buildGraph(wf(["A", { name: "Note", type: "n8n-nodes-base.stickyNote" }], []));
    expect([...g.nodes.keys()]).toEqual(["A"]);
  });

  it("handles cycles without an entry node", () => {
    const g = buildGraph(wf(["A", "B"], [["A", "B"], ["B", "A"]]));
    expect(g.backEdges).toHaveLength(1);
    expect(g.roots).toEqual(["A"]);
  });
});

describe("isExpression", () => {
  it("detects = prefix and {{ }}", () => {
    expect(isExpression("={{ $json.x }}")).toBe(true);
    expect(isExpression("=abc")).toBe(true);
    expect(isExpression("hi {{ 1 }}")).toBe(true);
    expect(isExpression("plain")).toBe(false);
    expect(isExpression(5)).toBe(false);
  });
});
