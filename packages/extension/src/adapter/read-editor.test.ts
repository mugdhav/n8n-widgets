// Author: Mugdha Vairagade
// The editor-state reader over hand-made fixtures shaped like the n8n 3.5.5 stores.
import { describe, expect, it } from "vitest";
import { createOverrideStore, memoryBackend } from "../storage";
import { runEstimate } from "../estimator/run";
import { REDACTED, plainCopy, readEditorState, sanitiseNode } from "./read-editor";
import { SECRET_MARKERS, editorNodes, pinia2x, pinia355 } from "./test-support";
import { toWorkflow, type ReadResult } from "./wire";

function ok(r: ReadResult) {
  if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r;
}

describe("readEditorState on the 3.5.5 layout", () => {
  it("reads the version, the nodes and the connections", () => {
    const r = ok(readEditorState(pinia355()));
    expect(r.n8nVersion).toBe("3.5.5");
    expect(r.support).toBe("primary");
    expect(r.workflow.id).toBe("wf-abc123");
    expect(r.workflow.name).toBe("My workflow");
    expect(r.workflow.nodes.map((n) => [n.name, n.type, n.typeVersion])).toEqual([
      ["When clicking 'Execute workflow'", "n8n-nodes-base.manualTrigger", 1],
      ["Wait", "n8n-nodes-base.wait", 1.1],
      ["HTTP Request", "n8n-nodes-base.httpRequest", 4.2],
    ]);
    expect(r.workflow.nodes[1]!.parameters).toEqual({ amount: 5, unit: "seconds" });
    expect(r.workflow.nodes[2]).toMatchObject({ retryOnFail: true, maxTries: 3 });
    expect(r.workflow.connections.Wait!.main).toEqual([[{ node: "HTTP Request", type: "main", index: 0 }]]);
  });

  it("feeds the engine: the Wait 5 s node sets the time floor", async () => {
    const wf = toWorkflow(ok(readEditorState(pinia355())).workflow);
    const store = createOverrideStore(memoryBackend());
    const r = runEstimate(wf, await store.loadLayers("x.app.n8n.cloud", wf.id));
    expect(r.time!.min).toBeGreaterThanOrEqual(5000);
    expect(r.time!.perNode.Wait!.min).toBe(5000);
  });

  it("an edited parameter shows up on the next read", () => {
    const pinia = pinia355();
    const before = ok(readEditorState(pinia)).workflow.nodes[1]!.parameters;
    expect(before).toMatchObject({ amount: 5 });
    pinia._s.get("workflowDocuments/wf-abc123@latest")!.allNodes = editorNodes(12);
    expect(ok(readEditorState(pinia)).workflow.nodes[1]!.parameters).toMatchObject({ amount: 12 });
  });

  it("never lets credential values, ids or other node fields cross", () => {
    const r = ok(readEditorState(pinia355()));
    const text = JSON.stringify(r);
    for (const secret of SECRET_MARKERS) expect(text, secret).not.toContain(secret);
    expect(text).not.toContain("cred-123");
    expect(text).not.toContain("should-not-cross");
    expect(text).not.toContain("issues");
    // Credentials: the type and the display name only.
    expect(r.workflow.nodes[2]!.credentials).toEqual({ httpHeaderAuth: { name: "My header auth" } });
    // Secret-looking parameters are replaced, the rest is kept.
    const p = r.workflow.nodes[2]!.parameters as Record<string, unknown>;
    expect(p.apiKey).toBe(REDACTED);
    expect(p.url).toBe("https://api.example.com/items");
    expect(p.headerParameters).toEqual({
      parameters: [
        { name: "Authorization", value: REDACTED },
        { name: "Accept", value: "application/json" },
      ],
    });
  });

  it("keeps only the item COUNT of pinned data, never the items", () => {
    const pinned = { Wait: [{ json: { email: "someone@example.com" } }, { json: { email: "other@example.com" } }], Empty: [] };
    const r = ok(readEditorState(pinia355({ pinned })));
    expect(r.workflow.pinCounts).toEqual({ Wait: 2 });
    expect(JSON.stringify(r)).not.toContain("example.com\"}");
    expect(JSON.stringify(r)).not.toContain("someone@");
    expect(toWorkflow(r.workflow).pinData).toEqual({ Wait: [{}, {}] });
  });

  it("reads through Vue-style reactive proxies", () => {
    const wrap = <T extends object>(o: T): T => new Proxy(o, {});
    const pinia = pinia355();
    const doc = pinia._s.get("workflowDocuments/wf-abc123@latest")!;
    doc.allNodes = wrap((doc.allNodes as unknown[]).map((n) => wrap(n as object)));
    expect(ok(readEditorState(pinia)).workflow.nodes).toHaveLength(3);
  });

  it("picks the document of the open workflow, not the placeholder", () => {
    const pinia = pinia355({ workflowId: "other-id" });
    expect(ok(readEditorState(pinia)).workflow.id).toBe("other-id");
  });
});

describe("readEditorState: states that are not numbers", () => {
  it("not hydrated yet: loading, not an error", () => {
    expect(readEditorState(pinia355({ hydrated: false }))).toEqual({ status: "loading" });
  });

  it("no document for the open workflow id yet: loading", () => {
    const pinia = pinia355();
    pinia._s.get("workflows")!.workflowId = "not-loaded-yet";
    expect(readEditorState(pinia)).toEqual({ status: "loading" });
    pinia._s.get("workflows")!.workflowId = "";
    expect(readEditorState(pinia)).toEqual({ status: "loading" });
  });

  it.each([
    ["1.123.0", "untested"],
    ["4.0.1", "untested"],
  ])("n8n %s is not tested: no workflow is read", (version) => {
    expect(readEditorState(pinia355({ version }))).toEqual({ status: "unsupported", reason: "version-untested", n8nVersion: version });
  });

  it("a version string that is not a version is unreadable", () => {
    expect(readEditorState(pinia355({ version: "latest" }))).toEqual({ status: "unsupported", reason: "version-unreadable" });
    expect(readEditorState(pinia355({ version: undefined }))).toEqual({ status: "unsupported", reason: "version-unreadable" });
    expect(readEditorState(pinia355({ version: 3 as unknown as string }))).toEqual({ status: "unsupported", reason: "version-unreadable" });
  });

  it("no Pinia, or no root store: nothing to read", () => {
    for (const bad of [undefined, null, 42, "x", {}, { _s: {} }, { _s: new Map() }]) {
      expect(readEditorState(bad), String(bad)).toEqual({ status: "unsupported", reason: "no-editor-state" });
    }
  });

  it("a document whose nodes are not a list: the shape changed", () => {
    expect(readEditorState(pinia355({ nodes: { a: 1 } }))).toEqual({ status: "unsupported", reason: "shape-changed", n8nVersion: "3.5.5" });
    expect(readEditorState(pinia355({ connections: [] }))).toEqual({ status: "unsupported", reason: "shape-changed", n8nVersion: "3.5.5" });
  });

  it("a node without a type: the shape changed", () => {
    const nodes = [{ name: "A", parameters: {} }];
    expect(readEditorState(pinia355({ nodes }))).toMatchObject({ status: "unsupported", reason: "shape-changed" });
  });

  it("no workflows store, or neither layout: the shape changed", () => {
    const pinia = pinia355();
    pinia._s.delete("workflows");
    expect(readEditorState(pinia)).toMatchObject({ status: "unsupported", reason: "shape-changed", n8nVersion: "3.5.5" });
    const bare = { _s: new Map<string, Record<string, unknown>>([["root", { versionCli: "3.6.0" }], ["workflows", { workflowId: "x" }]]) };
    expect(readEditorState(bare)).toMatchObject({ status: "unsupported", reason: "shape-changed", n8nVersion: "3.6.0" });
  });

});

describe("readEditorState on the 2.x layout (best effort, fixture only)", () => {
  it("reads workflows.workflow and marks it best effort", () => {
    const r = ok(readEditorState(pinia2x()));
    expect(r.support).toBe("best-effort");
    expect(r.n8nVersion).toBe("2.49.8");
    expect(r.workflow.nodes).toHaveLength(3);
    expect(JSON.stringify(r)).not.toContain(SECRET_MARKERS[0]!);
  });

  it("a changed 2.x shape is reported, not guessed", () => {
    expect(readEditorState(pinia2x("2.49.8", { nodes: "none" }))).toMatchObject({ status: "unsupported", reason: "shape-changed" });
  });
});

describe("sanitiseNode and plainCopy", () => {
  it("drops nodes with no name or type", () => {
    expect(sanitiseNode({ type: "x" })).toBeUndefined();
    expect(sanitiseNode({ name: "x" })).toBeUndefined();
    expect(sanitiseNode(null)).toBeUndefined();
  });

  it("copies reactive-looking values to plain JSON and survives cycles", () => {
    const a: Record<string, unknown> = { x: 1 };
    a.self = a;
    const out = plainCopy({ a, fn: () => 1, sym: Symbol("s"), n: NaN, big: [1, undefined, 2] }) as Record<string, unknown>;
    expect(out.fn).toBeUndefined();
    expect(out.n).toBeUndefined();
    expect(out.big).toEqual([1, null, 2]);
    expect((out.a as Record<string, unknown>).x).toBe(1);
    expect(JSON.stringify(out)).toBeTypeOf("string");
  });

  it("leaves expressions alone and keeps empty secret fields empty", () => {
    expect(plainCopy({ url: "={{ $json.url }}", token: "" })).toEqual({ url: "={{ $json.url }}", token: "" });
  });
});
