// Author: Mugdha Vairagade
// Hand-made fixtures for the reader tests. They imitate the SHAPE of the n8n 3.5.5 editor
// stores (see read-editor.ts). No third-party data and no real credentials: every secret-looking
// value below is a made-up marker that the tests assert never comes out.
import type { WireWorkflow } from "./wire";

export const SECRET_MARKERS = ["sk-LEAKED-API-KEY-0001", "LEAKED-PASSWORD-0002", "Bearer LEAKED-TOKEN-0003xyz", "LEAKED-COOKIE-0004"];

type Obj = Record<string, unknown>;

/** Editor nodes: Manual Trigger -> Wait 5 s -> HTTP Request (with secrets in places an editor could hold them). */
export function editorNodes(waitSeconds = 5): Obj[] {
  return [
    {
      id: "n1",
      name: "When clicking 'Execute workflow'",
      type: "n8n-nodes-base.manualTrigger",
      typeVersion: 1,
      position: [0, 0],
      parameters: {},
    },
    {
      id: "n2",
      name: "Wait",
      type: "n8n-nodes-base.wait",
      typeVersion: 1.1,
      position: [220, 0],
      parameters: { amount: waitSeconds, unit: "seconds" },
      webhookId: "should-not-cross",
    },
    {
      id: "n3",
      name: "HTTP Request",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4.2,
      position: [440, 0],
      parameters: {
        method: "GET",
        url: "https://api.example.com/items",
        sendHeaders: true,
        headerParameters: { parameters: [{ name: "Authorization", value: SECRET_MARKERS[2] }, { name: "Accept", value: "application/json" }] },
        apiKey: SECRET_MARKERS[0],
        options: { timeout: 10000 },
      },
      credentials: {
        httpHeaderAuth: { id: "cred-123", name: "My header auth", data: SECRET_MARKERS[1], accessToken: SECRET_MARKERS[3] },
      },
      retryOnFail: true,
      maxTries: 3,
      issues: { parameters: { url: ["x"] } },
    },
  ];
}

export function editorConnections(): Obj {
  return {
    "When clicking 'Execute workflow'": { main: [[{ node: "Wait", type: "main", index: 0 }]] },
    Wait: { main: [[{ node: "HTTP Request", type: "main", index: 0 }]] },
  };
}

export interface FixtureOptions {
  version?: string | undefined;
  workflowId?: string;
  hydrated?: boolean;
  nodes?: unknown;
  connections?: unknown;
  pinned?: unknown;
  name?: string;
}

/** A Pinia-like object: `_s` is a Map of stores, as in Pinia 2 and 3. 3.5.5 layout (document store). */
export function pinia355(o: FixtureOptions = {}): { _s: Map<string, Obj> } {
  const id = o.workflowId ?? "wf-abc123";
  const stores = new Map<string, Obj>();
  stores.set("root", "version" in o ? { versionCli: o.version } : { versionCli: "3.5.5" });
  stores.set("settings", {});
  stores.set("workflows", { workflowId: id, isNewWorkflow: false });
  // n8n keeps an empty placeholder next to the real one.
  stores.set("workflowDocuments/@latest", { workflowId: "", hydrated: false, name: "", allNodes: [], connectionsBySourceNode: {}, pinnedDataByNodeName: {} });
  stores.set(`workflowDocuments/${id}@latest`, {
    workflowId: id,
    hydrated: o.hydrated ?? true,
    name: o.name ?? "My workflow",
    allNodes: "nodes" in o ? o.nodes : editorNodes(),
    connectionsBySourceNode: "connections" in o ? o.connections : editorConnections(),
    pinnedDataByNodeName: "pinned" in o ? o.pinned : {},
  });
  return { _s: stores };
}

/** The older layout (2.x, best effort): the whole workflow on `workflows.workflow`. */
export function pinia2x(version = "2.49.8", o: { nodes?: unknown; connections?: unknown; pinData?: unknown } = {}): { _s: Map<string, Obj> } {
  const stores = new Map<string, Obj>();
  stores.set("root", { versionCli: version });
  stores.set("workflows", {
    workflowId: "wf-old",
    workflow: {
      id: "wf-old",
      name: "Old workflow",
      nodes: "nodes" in o ? o.nodes : editorNodes(),
      connections: "connections" in o ? o.connections : editorConnections(),
      pinData: o.pinData ?? {},
    },
  });
  return { _s: stores };
}

/** A small ok wire workflow for bridge tests. */
export function wireWorkflow(waitSeconds = 5): WireWorkflow {
  return {
    id: "wf-abc123",
    name: "My workflow",
    nodes: [
      { name: "Start", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, parameters: {} },
      { name: "Wait", type: "n8n-nodes-base.wait", typeVersion: 1.1, parameters: { amount: waitSeconds, unit: "seconds" } },
    ],
    connections: { Start: { main: [[{ node: "Wait", type: "main", index: 0 }]] } },
  };
}
