// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { estimate } from "@n8n-est/core";
import { buildOptions, jsonErrorOffset, lineCol, parseWorkflowJson, readNumber } from "./parse";
import { createMetrics } from "./metrics";

const bare = {
  name: "Demo",
  nodes: [
    { name: "Start", type: "n8n-nodes-base.manualTrigger" },
    { name: "Wait", type: "n8n-nodes-base.wait", typeVersion: 1.1, parameters: { amount: 5, unit: "seconds" } },
  ],
  connections: { Start: { main: [[{ node: "Wait", type: "main", index: 0 }]] } },
};

describe("parseWorkflowJson", () => {
  it("accepts a bare workflow", () => {
    const r = parseWorkflowJson(JSON.stringify(bare));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.workflow.nodes).toHaveLength(2);
      expect(r.warnings).toEqual([]);
    }
  });

  it("unwraps { workflow } and the templates API double wrapper", () => {
    const single = parseWorkflowJson(JSON.stringify({ workflow: bare }));
    const double = parseWorkflowJson(
      JSON.stringify({ workflow: { id: 1, name: "Template", workflow: { nodes: bare.nodes, connections: bare.connections } } }),
    );
    expect(single.ok && single.workflow.nodes.length).toBe(2);
    expect(double.ok && double.workflow.nodes.length).toBe(2);
    expect(double.ok && double.workflow.name).toBe("Template");
  });

  it("reports empty input and syntax errors with a line number", () => {
    const empty = parseWorkflowJson("   ");
    expect(empty.ok).toBe(false);
    const bad = parseWorkflowJson('{\n  "nodes": [,]\n}');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toBe('Invalid JSON at line 2, column 13 near ",]".');
  });

  it("rejects non-workflows, nameless and duplicate nodes", () => {
    expect(parseWorkflowJson("[]").ok).toBe(false);
    const noNodes = parseWorkflowJson('{"foo":1}');
    expect(!noNodes.ok && noNodes.error).toMatch(/nodes/);
    const noType = parseWorkflowJson('{"nodes":[{"name":"A"}],"connections":{}}');
    expect(!noType.ok && noType.error).toMatch(/type/);
    const dup = parseWorkflowJson('{"nodes":[{"name":"A","type":"x"},{"name":"A","type":"x"}],"connections":{}}');
    expect(!dup.ok && dup.error).toMatch(/Duplicate/);
  });

  it("warns on missing connections and dangling targets", () => {
    const noConn = parseWorkflowJson('{"nodes":[{"name":"A","type":"x"}]}');
    expect(noConn.ok && noConn.warnings[0]).toMatch(/connections/);
    const dangling = parseWorkflowJson(
      '{"nodes":[{"name":"A","type":"x"}],"connections":{"A":{"main":[[{"node":"B","type":"main","index":0}]]}}}',
    );
    expect(dangling.ok && dangling.warnings[0]).toMatch(/"B"/);
  });
});

describe("jsonErrorOffset", () => {
  it("agrees with JSON.parse on validity", () => {
    const valid = ['{"a":[1,-2.5e3,true,false,null,"x\\n\\u00e9"]}', " [] ", '""', "0"];
    for (const s of valid) expect(jsonErrorOffset(s)).toBe(-1);
  });

  it("points at the offending character", () => {
    expect(jsonErrorOffset('{\n  "nodes": [,]\n}')).toBe(14);
    expect(jsonErrorOffset('{"a":1')).toBe(6);
    expect(jsonErrorOffset('{"a":1,}')).toBe(7);
    expect(jsonErrorOffset("{} x")).toBe(3);
    expect(jsonErrorOffset('{"a":tru}')).toBe(8);
    expect(jsonErrorOffset('{"a":"\\q"}')).toBe(7);
  });
});

describe("number inputs", () => {
  it("lineCol is 1-based", () => {
    expect(lineCol("ab\ncd", 4)).toEqual({ line: 2, column: 2 });
  });

  it("readNumber falls back on bad input", () => {
    expect(readNumber("", 1, { min: 1 })).toBe(1);
    expect(readNumber("abc", 1, { min: 1 })).toBe(1);
    expect(readNumber("0", 1, { min: 1 })).toBe(1);
    expect(readNumber("7.9", 1, { min: 1, integer: true })).toBe(7);
    expect(readNumber("3.5", 4, { min: 0.1 })).toBe(3.5);
  });

  it("buildOptions maps inputs to EstimateOptions", () => {
    expect(buildOptions("10", "3")).toEqual({ assumedItems: 10, settings: { charsPerToken: 3 } });
    expect(buildOptions("", "")).toEqual({ assumedItems: 1, settings: { charsPerToken: 4 } });
  });
});

describe("real metrics", () => {
  it("estimates the parsed workflow: trigger 0 ms + Wait 5 s, and a cost result", () => {
    const r = parseWorkflowJson(JSON.stringify(bare));
    if (!r.ok) throw new Error(r.error);
    const opts = buildOptions("1", "4");
    const res = estimate(r.workflow, createMetrics(opts), opts);
    expect(res.time?.min).toBe(5000);
    expect(res.cost).toBeDefined();
    expect(res.time?.criticalPath).toEqual(["Start", "Wait"]);
  });
});
