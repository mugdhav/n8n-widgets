// Author: Mugdha Vairagade
// The panel's edit box as data: what an edit of one node's floor or price looks like,
// and how the typed values become a stored override. Pure: no DOM, no storage.
import { resolveLayered, type NodeResult } from "@n8n-est/core";
import { DEFAULT_FLOORS, UNKNOWN_TYPE_KEY } from "@n8n-est/time";
import { applyDraft, valueFields } from "../entrypoints/options/model";
import { keySchema, withoutSource, type EntryFor, type Metric, type Scope } from "../storage";
import type { RunLayers } from "./run";

/** Scopes as the panel names them; "type" is the store's "user" scope. */
export type EditScope = "node" | "workflow" | "type";

export const STORE_SCOPE: Record<EditScope, Scope> = { node: "node", workflow: "workflow", type: "user" };

export interface EditField {
  field: string;
  label: string;
  /** Unit shown next to the input, e.g. "ms" or "$ / 1M input tokens". */
  unit: string;
  /** Initial input text. */
  value: string;
}

export interface EditTarget {
  metric: Metric;
  nodeName: string;
  nodeType: string;
  /** Storage key: the node type (time) or the price key (cost). */
  key: string;
  /** The entry the inputs edit (without source). */
  base: Record<string, unknown>;
  fields: EditField[];
  /** Scopes this edit can be saved at. */
  scopes: EditScope[];
  /** True when the node had no value of its own (unknown type / no price). */
  isNew: boolean;
  hint?: string;
}

export interface EditTargetOptions {
  /** `sourceUrl` for prices typed in the panel (the schema requires one). */
  sourceUrl?: string;
  /** YYYY-MM-DD for `asOf` of new prices. Default: today (UTC). */
  today?: string;
}

const ALL_SCOPES: EditScope[] = ["node", "workflow", "type"];
const LANGCHAIN = "@n8n/n8n-nodes-langchain.";
export const PANEL_SOURCE_URL = "https://docs.n8n.io/";

function timeTarget(n: NodeResult, layers: RunLayers): EditTarget {
  const own = resolveLayered(layers.time, n.name, n.type);
  const entry =
    own?.value ?? resolveLayered(layers.time, n.name, UNKNOWN_TYPE_KEY)?.value ?? DEFAULT_FLOORS[UNKNOWN_TYPE_KEY]!;
  let base = withoutSource(entry);
  let hint: string | undefined;
  if (entry.rule === "fromParam") {
    // The value comes from the node's parameters; a floor typed here replaces it with a fixed one.
    const max = Number.isFinite(n.max) ? n.max : n.min;
    base = { rule: "fixed", minMs: n.min, maxMs: Math.max(n.min, max) };
    hint = "Read from the node's parameters; saving sets a fixed floor instead.";
  }
  const perItem = base.rule === "perItem";
  return {
    metric: "time",
    nodeName: n.name,
    nodeType: n.type,
    key: n.type,
    base,
    fields: [{ field: "minMs", label: "Min", unit: perItem ? "ms / item" : "ms", value: String(base.minMs) }],
    scopes: ALL_SCOPES,
    isNew: !own,
    ...(hint ? { hint } : {}),
  };
}

/** A price key the store accepts for this node; else a node-only `custom:` key. */
function costKey(n: NodeResult): { key: string; shared: boolean } {
  if (n.key && keySchema.cost.safeParse(n.key).success) return { key: n.key, shared: true };
  const slug = n.type.replace(/^[^A-Za-z0-9]+/, "").replace(/[^A-Za-z0-9._\-/]/g, "-") || "node";
  return { key: `custom:${slug}`, shared: false };
}

function costTarget(n: NodeResult, layers: RunLayers, opts: EditTargetOptions): EditTarget {
  const { key, shared } = costKey(n);
  const current = n.key ? resolveLayered(layers.cost, n.name, n.key)?.value : undefined;
  let base: Record<string, unknown> | undefined = current ? withoutSource(current) : undefined;
  let hint: string | undefined;
  if (!base || valueFields("cost", base).length === 0) {
    if (current) hint = `${current.rule === "planBased" ? "Plan-based" : "Free"} today; a price set here is counted per run.`;
    const common = current
      ? {
          provider: current.provider,
          label: current.label,
          asOf: current.asOf,
          sourceUrl: current.sourceUrl,
          ...(current.notes ? { notes: current.notes } : {}),
        }
      : {
          provider: key.slice(0, key.indexOf(":")),
          label: n.name,
          asOf: opts.today ?? new Date().toISOString().slice(0, 10),
          sourceUrl: opts.sourceUrl ?? PANEL_SOURCE_URL,
          notes: "set in the estimator panel",
        };
    base = n.type.startsWith(LANGCHAIN)
      ? { ...common, rule: "perToken", inputPerMTok: 0, outputPerMTok: 0 }
      : { ...common, rule: "perCall", pricePerCall: 0 };
  }
  if (!shared) hint = "No price key for this node: the price can only be set for this node.";
  return {
    metric: "cost",
    nodeName: n.name,
    nodeType: n.type,
    key,
    base,
    fields: valueFields("cost", base).map((f) => ({ ...f, value: String(base[f.field] ?? 0) })),
    scopes: shared ? ALL_SCOPES : ["node"],
    isNew: !current,
    ...(hint ? { hint } : {}),
  };
}

export function editTarget(metric: Metric, n: NodeResult, layers: RunLayers, opts: EditTargetOptions = {}): EditTarget {
  return metric === "time" ? timeTarget(n, layers) : costTarget(n, layers, opts);
}

/** Turn the typed values into the entry to store. Time inputs are ms, prices USD. */
export function buildEntry(
  t: EditTarget,
  draft: Record<string, string>,
): { ok: true; entry: EntryFor[Metric] } | { ok: false; error: string } {
  if (t.metric === "cost") {
    const r = applyDraft("cost", t.base, draft);
    return r.ok ? { ok: true, entry: r.entry as unknown as EntryFor["cost"] } : r;
  }
  const raw = (draft.minMs ?? "").trim();
  const ms = Number(raw);
  if (raw === "" || !Number.isFinite(ms)) return { ok: false, error: "Min: enter a number of milliseconds" };
  if (ms < 0) return { ok: false, error: "Min: must not be negative" };
  const maxMs = Math.max(typeof t.base.maxMs === "number" ? t.base.maxMs : ms, ms);
  return { ok: true, entry: { ...t.base, minMs: ms, maxMs } as unknown as EntryFor["time"] };
}
