import { describe, expect, it } from "vitest";
import { estimate, isTriggerType, type Metric, type N8nWorkflow } from "./index.js";
import { fakeTime, unitMetric, wf } from "../test/helpers.js";

const IF = "n8n-nodes-base.if";
const SWITCH = "n8n-nodes-base.switch";
const LOOP = "n8n-nodes-base.splitInBatches";
const EXEC = "n8n-nodes-base.executeWorkflow";

const time = (w: N8nWorkflow, opts = {}) => estimate(w, [fakeTime], opts).time!;

describe("estimate: paths", () => {
  it("sums a sequential chain", () => {
    const r = time(wf(["A", "B", "C"], [["A", "B"], ["B", "C"]]));
    expect([r.min, r.max]).toEqual([300, 300]);
    expect(r.criticalPath).toEqual(["A", "B", "C"]);
    expect(r.minPath).toEqual(["A", "B", "C"]);
  });

  it("takes the max of parallel fan-out for both min and max", () => {
    const r = time(
      wf(
        ["A", "Fast", { name: "Slow", type: "n8n-nodes-base.wait", parameters: { amount: 2 } }],
        [["A", "Fast"], ["A", "Slow"]],
      ),
    );
    expect([r.min, r.max]).toEqual([2100, 2100]);
    expect(r.criticalPath).toEqual(["A", "Slow"]);
  });

  it("IF: min = shortest branch, max = longest", () => {
    const r = time(
      wf(
        ["A", { name: "If", type: IF }, "T1", "T2", "F1"],
        [["A", "If"], ["If", "T1", 0], ["T1", "T2"], ["If", "F1", 1]],
      ),
    );
    expect(r.min).toBe(300);
    expect(r.max).toBe(400);
    expect(r.criticalPath).toEqual(["A", "If", "T1", "T2"]);
    expect(r.minPath).toEqual(["A", "If", "F1"]);
  });

  it("IF with an unconnected output: min skips the whole branch", () => {
    const r = time(wf(["A", { name: "If", type: IF }, "T1"], [["A", "If"], ["If", "T1", 0]]));
    expect([r.min, r.max]).toEqual([200, 300]);
  });

  it("Switch with 3 branches", () => {
    const r = time(
      wf(
        ["A", { name: "Sw", type: SWITCH }, "B0", "B1a", "B1b", "B2a", "B2b", "B2c"],
        [
          ["A", "Sw"],
          ["Sw", "B0", 0],
          ["Sw", "B1a", 1],
          ["B1a", "B1b"],
          ["Sw", "B2a", 2],
          ["B2a", "B2b"],
          ["B2b", "B2c"],
        ],
      ),
    );
    expect([r.min, r.max]).toEqual([300, 500]);
    expect(r.minPath).toEqual(["A", "Sw", "B0"]);
    expect(r.criticalPath).toEqual(["A", "Sw", "B2a", "B2b", "B2c"]);
  });

  it("Switch counts declared rules without connections as 0-length branches", () => {
    const r = time(
      wf(
        ["A", { name: "Sw", type: SWITCH, parameters: { rules: { values: [{}, {}, {}] } } }, "B0", "B1"],
        [["A", "Sw"], ["Sw", "B0", 0], ["Sw", "B1", 1]],
      ),
    );
    expect(r.min).toBe(200);
  });

  it("Merge after a parallel split waits for the slowest input", () => {
    const r = time(
      wf(
        ["A", "B", { name: "W", type: "n8n-nodes-base.wait", parameters: { amount: 1 } }, { name: "M", type: "n8n-nodes-base.merge" }, "Z"],
        [["A", "B"], ["A", "W"], ["B", "M"], ["W", "M"], ["M", "Z"]],
      ),
    );
    expect([r.min, r.max]).toEqual([1300, 1300]);
    expect(r.criticalPath).toEqual(["A", "W", "M", "Z"]);
  });

  it("Merge after an IF: min goes through the short branch", () => {
    const r = time(
      wf(
        ["A", { name: "If", type: IF }, "T", { name: "W", type: "n8n-nodes-base.wait", parameters: { amount: 1 } }, { name: "M", type: "n8n-nodes-base.merge" }],
        [["A", "If"], ["If", "T", 0], ["If", "W", 1], ["T", "M"], ["W", "M"]],
      ),
    );
    expect(r.min).toBe(400);
    expect(r.max).toBe(1300);
  });

  it("propagates an Infinity max without NaN", () => {
    const r = time(wf(["A", { name: "H", type: "test.human" }, "B"], [["A", "H"], ["H", "B"]]));
    expect(r.min).toBe(300);
    expect(r.max).toBe(Infinity);
    expect(Number.isNaN(r.max)).toBe(false);
    expect(r.criticalPath).toEqual(["A", "H", "B"]);
  });

  it("returns zeros for an empty workflow", () => {
    const r = time(wf([], []));
    expect([r.min, r.max, r.criticalPath.length]).toEqual([0, 0, 0]);
  });
});

describe("estimate: nodes", () => {
  it("disabled nodes evaluate to 0 with flag disabled", () => {
    const r = time(wf(["A", { name: "B", disabled: true }, "C"], [["A", "B"], ["B", "C"]]));
    expect([r.min, r.max]).toEqual([200, 200]);
    expect(r.perNode.B!.flags).toEqual(["disabled"]);
    expect(r.criticalPath).toEqual(["A", "B", "C"]);
  });

  it("sub-nodes are passed as attachments and are not path steps", () => {
    let seen: string[] = [];
    const metric = {
      ...fakeTime,
      evaluate: (node: Parameters<typeof fakeTime.evaluate>[0], ctx: Parameters<typeof fakeTime.evaluate>[1]) => {
        if (node.name === "Agent") seen = ctx.attachments.map((a) => a.name);
        return fakeTime.evaluate(node, ctx);
      },
    };
    const r = estimate(
      wf(
        ["T", { name: "Agent", type: "@n8n/n8n-nodes-langchain.agent" }, "Model", "Memory"],
        [["T", "Agent"], ["Model", "Agent", 0, "ai_languageModel"], ["Memory", "Agent", 0, "ai_memory"]],
      ),
      [metric],
    ).time!;
    expect(seen).toEqual(["Model", "Memory"]);
    expect([r.min, r.max]).toEqual([200, 200]);
    expect(r.criticalPath).toEqual(["T", "Agent"]);
    expect(r.perNode.Model).toBeUndefined();
  });

  it("lists unknown nodes and marks excluded results incomplete", () => {
    const r = time(
      wf(["A", { name: "U", type: "test.unknown" }, { name: "X", type: "test.excluded" }], [["A", "U"], ["U", "X"]]),
    );
    expect(r.unknownNodes).toEqual(["U", "X"]);
    expect(r.incomplete).toBe(true);
    expect(r.perNode.X!.total).toEqual({ min: 0, max: 0 });
    expect(r.max).toBe(200);
  });

  it("passes item counts from pinned data and assumedItems", () => {
    const seen: Record<string, { min: number; max: number }> = {};
    const metric = {
      ...unitMetric,
      evaluate: (node: { name: string }, ctx: { items: { min: number; max: number } }) => {
        seen[node.name] = ctx.items;
        return { min: 1, max: 1, flags: [] };
      },
    };
    estimate(wf(["A", "B", "C"], [["A", "B"], ["B", "C"]], { pinData: { B: [{}, {}, {}] } }), [metric], {
      assumedItems: 7,
    });
    expect(seen).toEqual({ A: { min: 7, max: 7 }, B: { min: 7, max: 7 }, C: { min: 3, max: 3 } });
  });

  it("adds perRun once", () => {
    const metric = { ...fakeTime, perRun: () => ({ min: 1, max: 2, note: "floor" }) };
    const r = estimate(wf(["A", "B"], [["A", "B"]]), [metric]).time!;
    expect([r.min, r.max]).toEqual([201, 202]);
    expect(r.perRun?.note).toBe("floor");
  });

  it("evaluates several metrics independently", () => {
    const r = estimate(wf(["A", "B"], [["A", "B"]]), [fakeTime, unitMetric]);
    expect(r.time!.max).toBe(200);
    expect(r.unit!.max).toBe(2);
  });
});

describe("estimate: loops", () => {
  const loopWf = (loopNode: object, pinData?: Record<string, unknown[]>) =>
    wf(
      ["Src", { name: "Loop", type: LOOP, typeVersion: 3, ...loopNode }, "B1", "B2", "Done"],
      [
        ["Src", "Loop"],
        ["Loop", "Done", 0],
        ["Loop", "B1", 1],
        ["B1", "B2"],
        ["B2", "Loop"],
      ],
      pinData ? { pinData } : {},
    );

  it("10 pinned items with batch size 1 run the body 10 times", () => {
    const r = time(loopWf({ parameters: { batchSize: 1 } }, { Src: Array.from({ length: 10 }, () => ({})) }));
    expect(r.perNode.B1!.runs).toEqual({ min: 10, max: 10 });
    expect(r.perNode.B2!.total).toEqual({ min: 1000, max: 1000 });
    expect(r.perNode.Done!.runs).toEqual({ min: 1, max: 1 });
    // Src + Loop + body (2 x 100 x 10) + Done
    expect([r.min, r.max]).toEqual([2300, 2300]);
    expect(r.criticalPath).toEqual(["Src", "Loop", "B1", "B2", "Done"]);
    expect(r.perNode.B1!.flags).not.toContain("assumed-items");
  });

  it("v3 default batch size is 1 and assumed items are flagged", () => {
    const r = time(loopWf({}), { assumedItems: 10 });
    expect(r.perNode.B1!.runs).toEqual({ min: 10, max: 10 });
    expect(r.perNode.B1!.flags).toContain("assumed-items");
  });

  it("uses ceil(items / batchSize)", () => {
    const r = time(loopWf({ parameters: { batchSize: 3 } }), { assumedItems: 10 });
    expect(r.perNode.B1!.runs).toEqual({ min: 4, max: 4 });
  });

  it("expression batch size: iterations 1..items, flagged", () => {
    const r = time(loopWf({ parameters: { batchSize: "={{ $json.n }}" } }), { assumedItems: 5 });
    expect(r.perNode.B1!.runs).toEqual({ min: 1, max: 5 });
    expect(r.perNode.Loop!.flags).toContain("expression-unresolved");
  });

  it("v1/v2 default batch size is 10", () => {
    const w = wf(
      ["Src", { name: "Loop", type: LOOP, typeVersion: 2 }, "B1"],
      [["Src", "Loop"], ["Loop", "B1"], ["B1", "Loop"]],
    );
    const r = time(w, { assumedItems: 25 });
    expect(r.perNode.B1!.runs).toEqual({ min: 3, max: 3 });
  });

  it("nested loops multiply runs", () => {
    const w = wf(
      ["Src", { name: "Outer", type: LOOP, typeVersion: 3, parameters: { batchSize: 2 } }, { name: "Inner", type: LOOP, typeVersion: 3 }, "Body", "AfterInner"],
      [
        ["Src", "Outer"],
        ["Outer", "Inner", 1],
        ["Inner", "Body", 1],
        ["Body", "Inner"],
        ["Inner", "AfterInner", 0],
        ["AfterInner", "Outer"],
      ],
    );
    const r = time(w, { assumedItems: 6 });
    expect(r.perNode.AfterInner!.runs).toEqual({ min: 3, max: 3 });
    expect(r.perNode.Body!.runs).toEqual({ min: 6, max: 6 });
  });
});

describe("estimate: sub-workflows", () => {
  const child = wf(["C1", "C2"], [["C1", "C2"]], { id: "child" });

  it("adds the resolved sub-workflow to the Execute Workflow node", () => {
    const parent = wf(
      ["A", { name: "Exec", type: EXEC, parameters: { workflowId: { __rl: true, value: "child", mode: "list" } } }],
      [["A", "Exec"]],
      { id: "parent" },
    );
    const r = time(parent, { resolveSubworkflow: (id: string) => (id === "child" ? child : undefined) });
    expect(r.perNode.Exec!.max).toBe(300);
    expect([r.min, r.max]).toEqual([400, 400]);
  });

  it("accepts a string workflowId and mode each multiplies by items", () => {
    const parent = wf(["A", { name: "Exec", type: EXEC, parameters: { workflowId: "child", mode: "each" } }], [["A", "Exec"]]);
    const r = time(parent, { resolveSubworkflow: () => child, assumedItems: 3 });
    expect(r.perNode.Exec!.max).toBe(100 + 200 * 3);
  });

  it("flags unresolved targets", () => {
    const parent = wf(["A", { name: "Exec", type: EXEC, parameters: { workflowId: "missing" } }], [["A", "Exec"]]);
    const r = time(parent, { resolveSubworkflow: () => undefined });
    expect(r.perNode.Exec!.flags).toContain("subworkflow-unresolved");
    expect(r.unknownNodes).toEqual(["Exec"]);
    expect(r.max).toBe(200);
    const r2 = time(wf([{ name: "Exec", type: EXEC, parameters: { workflowId: "={{ $json.id }}" } }], []));
    expect(r2.perNode.Exec!.flags).toContain("subworkflow-unresolved");
  });

  it("guards recursion cycles", () => {
    const a = wf(["A1", { name: "CallB", type: EXEC, parameters: { workflowId: "b" } }], [["A1", "CallB"]], { id: "a" });
    const b = wf(["B1", { name: "CallA", type: EXEC, parameters: { workflowId: "a" } }], [["B1", "CallA"]], { id: "b" });
    const all: Record<string, N8nWorkflow> = { a, b };
    const r = time(a, { resolveSubworkflow: (id: string) => all[id] });
    // A1 + CallB(100 + B1 + CallA(100, cycle -> 0))
    expect(r.max).toBe(400);
    expect(Number.isFinite(r.max)).toBe(true);
  });

  it("flags the cycle on the node that closes it", () => {
    const self = wf([{ name: "Me", type: EXEC, parameters: { workflowId: "self" } }], [], { id: "self" });
    const r = time(self, { resolveSubworkflow: () => self });
    expect(r.perNode.Me!.flags).toContain("cycle");
    expect(r.unknownNodes).toEqual(["Me"]);
  });

  it("lifts a cycle inside the child onto the top-level calling node", () => {
    const a = wf(["A1", { name: "CallB", type: EXEC, parameters: { workflowId: "b" } }], [["A1", "CallB"]], { id: "a" });
    const b = wf(["B1", { name: "CallA", type: EXEC, parameters: { workflowId: "a" } }], [["B1", "CallA"]], { id: "b" });
    const all: Record<string, N8nWorkflow> = { a, b };
    const r = time(a, { resolveSubworkflow: (id: string) => all[id] });
    expect(r.perNode.CallB!.flags).toContain("cycle");
    expect(r.perNode.CallB!.note).toContain("CallA");
    expect(r.unknownNodes).toEqual(["CallB"]);
  });

  it("lifts an unresolved call two levels up, but not other child unknowns", () => {
    const c = wf(
      [{ name: "Odd", type: "test.unknown" }, { name: "CallX", type: EXEC, parameters: { workflowId: "missing" } }],
      [["Odd", "CallX"]],
      { id: "c" },
    );
    const b = wf([{ name: "CallC", type: EXEC, parameters: { workflowId: "c" } }], [], { id: "b" });
    const a = wf([{ name: "CallB", type: EXEC, parameters: { workflowId: "b" } }], [], { id: "a" });
    const all: Record<string, N8nWorkflow> = { a, b, c };
    const r = time(a, { resolveSubworkflow: (id: string) => all[id] });
    expect(r.perNode.CallB!.flags).toContain("subworkflow-unresolved");
    expect(r.perNode.CallB!.flags).not.toContain("unknown-type");
    expect(r.unknownNodes).toEqual(["CallB"]);
    // Child-only unknowns (no cycle / unresolved) still stay in the child.
    const onlyOdd = wf([{ name: "Odd", type: "test.unknown" }], [], { id: "c" });
    const r2 = time(b, { resolveSubworkflow: () => onlyOdd });
    expect(r2.unknownNodes).toEqual([]);
  });

  it("stops at maxDepth", () => {
    const deep = (n: number): N8nWorkflow =>
      wf([{ name: "Call", type: EXEC, parameters: { workflowId: `w${n + 1}` } }], [], { id: `w${n}` });
    const r = time(deep(0), { resolveSubworkflow: (id: string) => deep(Number(id.slice(1))), maxDepth: 2 });
    // w0.Call -> w1.Call -> w2.Call (depth 2, cannot go to 3)
    expect(r.max).toBe(300);
  });
});

describe("estimate: triggers", () => {
  const MANUAL = "n8n-nodes-base.manualTrigger";
  const HOOK = "n8n-nodes-base.webhook";
  const SUBTRIG = "n8n-nodes-base.executeWorkflowTrigger";

  it("recognises trigger types", () => {
    expect(isTriggerType(HOOK)).toBe(true);
    expect(isTriggerType("@n8n/n8n-nodes-langchain.chatTrigger")).toBe(true);
    expect(isTriggerType("n8n-nodes-base.gmailTrigger")).toBe(true);
    expect(isTriggerType("custom.someTRIGGER")).toBe(true);
    expect(isTriggerType("n8n-nodes-base.start")).toBe(true);
    expect(isTriggerType("n8n-nodes-base.noOp")).toBe(false);
  });

  it("several triggers are alternatives: min = shortest chain, max = longest", () => {
    const w = wf(
      [{ name: "T1", type: "n8n-nodes-base.scheduleTrigger" }, "A", { name: "T2", type: HOOK }, "B", "C"],
      [["T1", "A"], ["T2", "B"], ["B", "C"]],
    );
    const r = time(w);
    expect([r.min, r.max]).toEqual([200, 300]);
    expect(r.criticalPath).toEqual(["T2", "B", "C"]);
    expect(r.minPath).toEqual(["T1", "A"]);
  });

  it("ignores stray non-trigger roots for totals but lists them with a note", () => {
    const w = wf(
      [{ name: "T", type: MANUAL }, "A", "Stray", { name: "Lost", type: "test.unknown" }, "Merge"],
      [["T", "A"], ["Stray", "Lost"], ["Lost", "Merge"], ["A", "Merge"]],
    );
    const r = time(w);
    expect([r.min, r.max]).toEqual([300, 300]);
    expect(r.perNode.Stray!.note).toBe("not connected to a trigger");
    expect(r.perNode.Lost!.note).toBe("not connected to a trigger");
    expect(r.perNode.Merge!.note).toBeUndefined();
    expect(r.unknownNodes).toEqual([]);
    expect(r.criticalPath).toEqual(["T", "A", "Merge"]);
  });

  it("without any trigger, every root is still a parallel start", () => {
    const r = time(wf(["A", "B", "C"], [["B", "C"]]));
    expect([r.min, r.max]).toEqual([200, 200]);
    expect(r.perNode.A!.note).toBeUndefined();
  });

  it("a sub-workflow starts at its Execute Workflow Trigger, not its manual trigger", () => {
    const child = wf(
      [{ name: "Manual", type: MANUAL }, "M1", "M2", "M3", { name: "Start", type: SUBTRIG }, "E1"],
      [["Manual", "M1"], ["M1", "M2"], ["M2", "M3"], ["Start", "E1"]],
      { id: "child" },
    );
    const parent = wf(
      [{ name: "T", type: MANUAL }, { name: "Exec", type: EXEC, parameters: { workflowId: "child" } }],
      [["T", "Exec"]],
    );
    const r = time(parent, { resolveSubworkflow: () => child });
    expect(r.perNode.Exec!.max).toBe(300);
    expect(r.max).toBe(400);
    expect(r.perNode.Exec!.note).toBeUndefined();
    // Run on its own, the manual chain is still editor-only next to the real trigger.
    const own = time(child);
    expect([own.min, own.max]).toEqual([200, 200]);
    expect(own.perNode.M3!.note).toBe("manual-only chain (editor runs only)");
  });

  it("drops manual-only chains when a non-manual trigger exists", () => {
    const w = wf(
      [
        { name: "Setup", type: MANUAL },
        "Create",
        { name: "Odd", type: "test.unknown" },
        { name: "Hook", type: HOOK },
        "B",
        "Shared",
      ],
      [["Setup", "Create"], ["Create", "Odd"], ["Odd", "Shared"], ["Hook", "B"], ["B", "Shared"]],
    );
    const r = time(w);
    expect([r.min, r.max]).toEqual([300, 300]);
    expect(r.criticalPath).toEqual(["Hook", "B", "Shared"]);
    expect(r.minPath).toEqual(["Hook", "B", "Shared"]);
    for (const n of ["Setup", "Create", "Odd"]) expect(r.perNode[n]!.note).toBe("manual-only chain (editor runs only)");
    expect(r.perNode.Shared!.note).toBeUndefined();
    expect(r.unknownNodes).toEqual([]);
    expect(r.incomplete).toBe(false);
  });

  it("keeps manual triggers when they are the only triggers", () => {
    const w = wf(
      [{ name: "M1", type: MANUAL }, "A", { name: "M2", type: MANUAL }, "B", "C", "Stray"],
      [["M1", "A"], ["M2", "B"], ["B", "C"]],
    );
    const r = time(w);
    expect([r.min, r.max]).toEqual([200, 300]);
    expect(r.perNode.A!.note).toBeUndefined();
    expect(r.perNode.Stray!.note).toBe("not connected to a trigger");
  });
});

describe("estimate: error outputs", () => {
  it("onError continueErrorOutput: success and error outputs are exclusive", () => {
    const r = time(
      wf(
        ["T", { name: "Http", onError: "continueErrorOutput" }, "S1", "S2", "E1"],
        [["T", "Http"], ["Http", "S1", 0], ["S1", "S2"], ["Http", "E1", 1]],
      ),
    );
    expect([r.min, r.max]).toEqual([300, 400]);
    expect(r.minPath).toEqual(["T", "Http", "E1"]);
    expect(r.criticalPath).toEqual(["T", "Http", "S1", "S2"]);
  });

  it("an unwired error output is a 0-length branch", () => {
    const r = time(wf(["T", { name: "Http", onError: "continueErrorOutput" }, "S1"], [["T", "Http"], ["Http", "S1", 0]]));
    expect([r.min, r.max]).toEqual([200, 300]);
  });

  it("without continueErrorOutput both outputs stay parallel", () => {
    const r = time(
      wf(["T", { name: "Http", onError: "continueRegularOutput" }, "S1", "E1"], [["T", "Http"], ["Http", "S1", 0], ["Http", "E1", 1]]),
    );
    expect([r.min, r.max]).toEqual([300, 300]);
  });

  it("IF with continueErrorOutput has a third (error) output", () => {
    const r = time(
      wf(
        ["T", { name: "If", type: IF, onError: "continueErrorOutput" }, "A1", "A2", "B1", "B2"],
        [["T", "If"], ["If", "A1", 0], ["A1", "A2"], ["If", "B1", 1], ["B1", "B2"]],
      ),
    );
    // Output 2 (error) is unwired: min ends at the IF.
    expect([r.min, r.max]).toEqual([200, 400]);
  });
});

describe("estimate: metric-marked incomplete", () => {
  const partial: Metric = {
    id: "cost",
    unit: "USD",
    evaluate: (node) =>
      node.name === "Agent" ? { min: 2, max: 3, incomplete: true, flags: [], note: "tool unpriced" } : { min: 1, max: 1, flags: [] },
  };

  it("keeps the value but marks the result incomplete and lists the node", () => {
    const r = estimate(wf(["T", "Agent", "Z"], [["T", "Agent"], ["Agent", "Z"]]), [partial]).cost!;
    expect([r.min, r.max]).toEqual([4, 5]);
    expect(r.incomplete).toBe(true);
    expect(r.unknownNodes).toEqual(["Agent"]);
    expect(r.perNode.Agent!.total).toEqual({ min: 2, max: 3 });
  });

  it("is ignored on nodes no trigger reaches", () => {
    const w = wf(
      [{ name: "T", type: "n8n-nodes-base.webhook" }, "Z", "Agent"],
      [["T", "Z"]],
    );
    const r = estimate(w, [partial]).cost!;
    expect(r.incomplete).toBe(false);
    expect(r.unknownNodes).toEqual([]);
  });
});

describe("estimate: fire-and-forget sub-workflows", () => {
  const child = wf(["C1", "C2"], [["C1", "C2"]], { id: "child" });

  it("does not add the child when waitForSubWorkflow is false", () => {
    for (const parameters of [
      { workflowId: "child", options: { waitForSubWorkflow: false } },
      { workflowId: "child", waitForSubWorkflow: false },
    ]) {
      const r = time(wf(["A", { name: "Exec", type: EXEC, parameters }], [["A", "Exec"]]), {
        resolveSubworkflow: () => child,
      });
      expect(r.perNode.Exec!.max).toBe(100);
      expect(r.perNode.Exec!.note).toBe("sub-workflow not awaited");
      expect(r.perNode.Exec!.flags).not.toContain("subworkflow-unresolved");
      expect(r.max).toBe(200);
    }
  });

  it("still adds the child when waitForSubWorkflow is true", () => {
    const parent = wf(
      ["A", { name: "Exec", type: EXEC, parameters: { workflowId: "child", options: { waitForSubWorkflow: true } } }],
      [["A", "Exec"]],
    );
    expect(time(parent, { resolveSubworkflow: () => child }).perNode.Exec!.max).toBe(300);
  });
});

describe("estimate: Merge item counts", () => {
  const MERGE = "n8n-nodes-base.merge";
  const seen: Record<string, { min: number; max: number }> = {};
  const recorder: Metric = {
    id: "rec",
    unit: "n",
    evaluate(node, ctx) {
      seen[node.name] = ctx.items;
      return { min: 1, max: 1, flags: [] };
    },
  };
  const build = (parameters?: Record<string, unknown>): N8nWorkflow =>
    wf(
      [
        { name: "T", type: "n8n-nodes-base.manualTrigger" },
        "A",
        "B",
        { name: "M", type: MERGE, typeVersion: 3, ...(parameters ? { parameters } : {}) },
        "Z",
      ],
      [["T", "A"], ["T", "B"], ["A", "M"], ["B", "M"], ["M", "Z"]],
      { pinData: { A: [{}, {}, {}], B: [{}, {}] } },
    );

  it("append (explicit or default mode): max = sum of inputs, min = largest input", () => {
    for (const p of [undefined, { mode: "append" }]) {
      estimate(build(p), [recorder]);
      expect(seen.M).toEqual({ min: 3, max: 5 });
      expect(seen.Z).toEqual({ min: 3, max: 5 });
    }
  });

  it("other modes keep min / max over inputs", () => {
    estimate(build({ mode: "combine" }), [recorder]);
    expect(seen.Z).toEqual({ min: 2, max: 3 });
  });
});
