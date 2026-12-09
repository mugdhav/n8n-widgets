// Author: Mugdha Vairagade
// Reads the workflow open in the n8n editor out of the editor's Pinia stores. Pure over the
// `pinia` object it is given, so it can be tested with hand-made fixtures. It runs in the page
// (MAIN world); the only caller that touches `window` is page-reader.ts.
//
// Shapes seen on n8n Cloud 3.5.5 (read live, 2026-12-10):
//   pinia._s                                  Map<storeId, store>
//   root.versionCli                           "3.5.5"
//   workflows.workflowId                      id of the open workflow (set on /workflow/new too)
//   "workflowDocuments/<id>@latest" store     { workflowId, hydrated, name, allNodes[],
//                                               connectionsBySourceNode, pinnedDataByNodeName }
// Older (2.x, best effort, NOT verified live): workflows.workflow = { id, name, nodes, connections, pinData }.
//
// Never reads credential values. Credentials are reduced to { type: { name } }. Everything the
// engine does not need is dropped before the result can cross the bridge.
import type { ConnectionTarget, CredentialRef, N8nConnections, N8nNode } from "@n8n-est/core";
import { MAX_PIN_COUNT, classifyVersion, type ReadResult, type WireWorkflow } from "./wire";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const MAX_DEPTH = 24;
const MAX_NODES = 5_000;

/** Parameter keys whose string values look like secrets. Values are replaced, never copied. */
const SECRET_KEY = /^(authorization|proxy-authorization|x-api-key|api[-_ ]?key|apikey|access[-_ ]?token|auth[-_ ]?token|refresh[-_ ]?token|token|secret|client[-_ ]?secret|password|passwd|cookie|set-cookie)$/i;
const SECRET_VALUE = /^(bearer|basic)\s+\S{8,}/i;
export const REDACTED = "[redacted]";

/** Plain-data copy of a (possibly Vue-reactive) value: JSON-safe, bounded, with secret-looking values redacted. */
export function plainCopy(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value === null ? null : undefined;
  const t = typeof value;
  if (t === "string") {
    const s = value as string;
    return !s.startsWith("=") && SECRET_VALUE.test(s) ? REDACTED : s;
  }
  if (t === "number") return Number.isFinite(value as number) ? value : undefined;
  if (t === "boolean") return value;
  if (t !== "object" || depth >= MAX_DEPTH) return undefined;
  const o = value as object;
  if (seen.has(o)) return undefined;
  seen.add(o);
  try {
    if (Array.isArray(o)) return o.map((v) => plainCopy(v, depth + 1, seen) ?? null);
    const out: Obj = {};
    const rec = o as Obj;
    // `{ name: "Authorization", value: "..." }` pairs (HTTP headers / query / body parameters).
    const pairIsSecret = typeof rec.name === "string" && SECRET_KEY.test(rec.name) && "value" in rec;
    for (const k of Object.keys(rec)) {
      let v: unknown;
      if (SECRET_KEY.test(k) && typeof rec[k] === "string" && (rec[k] as string) !== "") v = REDACTED;
      else if (pairIsSecret && k === "value" && typeof rec[k] === "string") v = REDACTED;
      else v = plainCopy(rec[k], depth + 1, seen);
      if (v !== undefined) out[k] = v;
    }
    return out;
  } finally {
    seen.delete(o);
  }
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function credentialsOf(v: unknown): Record<string, CredentialRef> | undefined {
  if (!isObj(v)) return undefined;
  const out: Record<string, CredentialRef> = {};
  for (const type of Object.keys(v)) {
    const ref = v[type];
    // Only the display name. The id and anything else on the reference stay behind.
    out[type] = isObj(ref) && typeof ref.name === "string" ? { name: ref.name } : {};
  }
  return out;
}

/** One editor node to the engine's node type, or undefined when it has no name or type. */
export function sanitiseNode(raw: unknown): N8nNode | undefined {
  if (!isObj(raw)) return undefined;
  const name = str(raw.name);
  const type = str(raw.type);
  if (!name || !type) return undefined;
  const node: N8nNode = { name, type };
  const id = str(raw.id);
  if (id !== undefined) node.id = id;
  if (typeof raw.typeVersion === "number" && Number.isFinite(raw.typeVersion)) node.typeVersion = raw.typeVersion;
  const pos = raw.position;
  if (Array.isArray(pos) && pos.length === 2 && typeof pos[0] === "number" && typeof pos[1] === "number") node.position = [pos[0], pos[1]];
  const params = plainCopy(raw.parameters);
  node.parameters = isObj(params) ? params : {};
  const creds = credentialsOf(raw.credentials);
  if (creds) node.credentials = creds;
  if (typeof raw.disabled === "boolean") node.disabled = raw.disabled;
  if (typeof raw.retryOnFail === "boolean") node.retryOnFail = raw.retryOnFail;
  if (typeof raw.maxTries === "number") node.maxTries = raw.maxTries;
  if (typeof raw.waitBetweenTries === "number") node.waitBetweenTries = raw.waitBetweenTries;
  if (typeof raw.executeOnce === "boolean") node.executeOnce = raw.executeOnce;
  const onError = str(raw.onError);
  if (onError !== undefined) node.onError = onError;
  return node;
}

/** `connections[source][type][outputIndex] = [{ node, type, index }]`. Malformed pieces are dropped. */
export function sanitiseConnections(raw: unknown): N8nConnections | undefined {
  if (!isObj(raw)) return undefined;
  const out: N8nConnections = {};
  for (const source of Object.keys(raw)) {
    const byType = raw[source];
    if (!isObj(byType)) continue;
    const types: N8nConnections[string] = {};
    for (const type of Object.keys(byType)) {
      const outputs = byType[type];
      if (!Array.isArray(outputs)) continue;
      types[type] = outputs.map((targets): ConnectionTarget[] | null => {
        if (!Array.isArray(targets)) return null;
        const list: ConnectionTarget[] = [];
        for (const t of targets) {
          if (isObj(t) && typeof t.node === "string") {
            list.push({ node: t.node, type: str(t.type) ?? type, index: typeof t.index === "number" ? t.index : 0 });
          }
        }
        return list;
      });
    }
    out[source] = types;
  }
  return out;
}

/** Item counts of pinned nodes. The items themselves are never copied. */
export function pinCountsOf(raw: unknown): Record<string, number> | undefined {
  const counts: Record<string, number> = {};
  const add = (name: string, items: unknown) => {
    if (Array.isArray(items) && items.length > 0) counts[name] = Math.min(items.length, MAX_PIN_COUNT);
  };
  if (raw instanceof Map) {
    for (const [k, v] of raw) if (typeof k === "string") add(k, v);
  } else if (isObj(raw)) {
    for (const k of Object.keys(raw)) add(k, raw[k]);
  } else return undefined;
  return Object.keys(counts).length > 0 ? counts : undefined;
}

/** Normalise a list of editor nodes plus their connections into the wire workflow. Undefined when the shape is not known. */
export function normaliseWorkflow(
  input: { id?: unknown; name?: unknown; nodes: unknown; connections: unknown; pinned?: unknown },
): WireWorkflow | undefined {
  if (!Array.isArray(input.nodes) || input.nodes.length > MAX_NODES) return undefined;
  const nodes: N8nNode[] = [];
  for (const raw of input.nodes) {
    const n = sanitiseNode(raw);
    // A node without a name or type means the store is not shaped the way we think.
    if (!n) return undefined;
    nodes.push(n);
  }
  const connections = sanitiseConnections(input.connections);
  if (!connections) return undefined;
  const wf: WireWorkflow = { nodes, connections };
  const id = str(input.id);
  if (id) wf.id = id;
  const name = str(input.name);
  if (name !== undefined) wf.name = name;
  const pins = pinCountsOf(input.pinned);
  if (pins) wf.pinCounts = pins;
  return wf;
}

function storesOf(pinia: unknown): Map<string, Obj> | undefined {
  if (!isObj(pinia)) return undefined;
  const s = pinia._s;
  if (!(s instanceof Map)) return undefined;
  return s as Map<string, Obj>;
}

const DOC_PREFIX = "workflowDocuments/";

/**
 * Read the open workflow from the Pinia instance.
 * - `no-editor-state`: no stores (not an n8n editor, or still booting).
 * - `version-unreadable` / `version-untested`: decided before the workflow is touched.
 * - `loading`: the workflow store is not hydrated yet (the caller times this out).
 * - `shape-changed`: stores exist but the workflow is not where we expect it.
 */
export function readEditorState(pinia: unknown): ReadResult {
  const stores = storesOf(pinia);
  if (!stores) return { status: "unsupported", reason: "no-editor-state" };

  const root = stores.get("root");
  const rawVersion = root ? root.versionCli : undefined;
  if (typeof rawVersion !== "string" || classifyVersion(rawVersion) === undefined) {
    return { status: "unsupported", reason: root ? "version-unreadable" : "no-editor-state" };
  }
  const n8nVersion = rawVersion.trim();
  const support = classifyVersion(n8nVersion);
  if (support === "untested" || support === undefined) {
    return { status: "unsupported", reason: "version-untested", n8nVersion };
  }

  const workflows = stores.get("workflows");
  if (!workflows) return { status: "unsupported", reason: "shape-changed", n8nVersion };
  const currentId = str(workflows.workflowId);

  // 3.x: a document store per open workflow.
  const docKeys = [...stores.keys()].filter((k) => k.startsWith(DOC_PREFIX));
  if (docKeys.length > 0) {
    if (!currentId) return { status: "loading" };
    const doc = docKeys.map((k) => stores.get(k)).find((d) => d && d.workflowId === currentId);
    if (!doc) return { status: "loading" };
    // Only an explicit `false` means "still loading": a renamed flag must not hang the pill.
    if (doc.hydrated === false) return { status: "loading" };
    const wf = normaliseWorkflow({
      id: currentId,
      name: doc.name,
      nodes: doc.allNodes,
      connections: doc.connectionsBySourceNode,
      pinned: doc.pinnedDataByNodeName,
    });
    return wf ? { status: "ok", n8nVersion, support, workflow: wf } : { status: "unsupported", reason: "shape-changed", n8nVersion };
  }

  // 2.x and older stores: workflows.workflow holds the whole workflow.
  const legacy = workflows.workflow;
  if (isObj(legacy)) {
    const wf = normaliseWorkflow({
      id: str(legacy.id) ?? currentId,
      name: legacy.name,
      nodes: legacy.nodes,
      connections: legacy.connections,
      pinned: legacy.pinData,
    });
    return wf ? { status: "ok", n8nVersion, support, workflow: wf } : { status: "unsupported", reason: "shape-changed", n8nVersion };
  }
  return { status: "unsupported", reason: "shape-changed", n8nVersion };
}
