// Author: Mugdha Vairagade
// Row model and formatting for the options page. Pure: no DOM, no storage.
import type { Source } from "@n8n-est/core";
import { withoutSource, type DefaultTables, type HostOverrides, type Metric, type Scope } from "../../storage";

export interface ValueField {
  field: string;
  label: string;
  /** Unit as shown next to the value. */
  unit: string;
}

export interface Row {
  id: string;
  metric: Metric;
  key: string;
  label: string;
  /** "user" on the main row of a key; "workflow"/"node" on per-workflow sub-rows. */
  scope: Scope;
  workflowId?: string;
  nodeName?: string;
  /** The entry this row shows (without source). */
  entry: Record<string, unknown>;
  source: Source;
  /** True when this row's scope holds a stored override that can be reset. */
  overridden: boolean;
  defaultEntry?: Record<string, unknown>;
  defaultChanged: boolean;
  /**
   * Set when a value went through currency conversion. Prices in the table are USD today,
   * so nothing sets it yet; the UI applies the asterisk + amber + tooltip rule when it does.
   */
  converted?: { tooltip: string };
}

/* ---------- formatting (docs/developer/design.md: seconds with one decimal, USD) ---------- */

export function formatSeconds(ms: number): string {
  if (ms === Infinity) return "∞";
  if (!Number.isFinite(ms) || ms < 0) return "–";
  if (ms < 50) return "0.0s";
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd < 0) return "–";
  if (usd === 0) return "$0";
  if (usd >= 1) return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (usd < 0.000001) return "<$0.000001";
  return `$${usd.toFixed(6).replace(/(\.\d\d\d*?)0+$/, "$1")}`;
}

/* ---------- value fields ---------- */

const TIME_FIELDS: ValueField[] = [
  { field: "minMs", label: "min", unit: "s" },
  { field: "maxMs", label: "max", unit: "s" },
];

export function valueFields(metric: Metric, entry: Record<string, unknown>): ValueField[] {
  if (metric === "time") return TIME_FIELDS;
  switch (entry.rule) {
    case "perToken": {
      const f: ValueField[] = [
        { field: "inputPerMTok", label: "input", unit: "$ / 1M input tokens" },
        { field: "outputPerMTok", label: "output", unit: "$ / 1M output tokens" },
      ];
      if (typeof entry.cachedInputPerMTok === "number") {
        f.push({ field: "cachedInputPerMTok", label: "cached", unit: "$ / 1M cached input tokens" });
      }
      return f;
    }
    case "perCall":
      return [{ field: "pricePerCall", label: "call", unit: "$ / call" }];
    case "perChar":
      return [{ field: "pricePerMChar", label: "chars", unit: "$ / 1M characters" }];
    case "perUnit":
      return [{ field: "pricePerUnit", label: String(entry.unit ?? "unit"), unit: `$ / ${String(entry.unit ?? "unit")}` }];
    case "perItem":
      return [{ field: "pricePerItem", label: "item", unit: "$ / item" }];
    default:
      return [];
  }
}

export function formatValue(metric: Metric, n: unknown): string {
  if (typeof n !== "number") return "–";
  return metric === "time" ? formatSeconds(n) : formatUsd(n);
}

/** "n8n-nodes-base.httpRequest" -> "Http Request". */
export function nodeTypeLabel(type: string): string {
  if (type === "*") return "Unknown node type (fallback)";
  const tail = type.slice(type.lastIndexOf(".") + 1);
  const words = tail.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/* ---------- rows ---------- */

function strip(e: object | undefined): Record<string, unknown> | undefined {
  return e ? withoutSource(e) : undefined;
}

export function buildRows(metric: Metric, defaults: DefaultTables, data: HostOverrides): Row[] {
  const defs = (metric === "time" ? defaults.time : defaults.cost) as Partial<Record<string, object>>;
  const ovs = data[metric] as Record<string, { user?: object; workflow?: Record<string, object>; node?: Record<string, Record<string, object>> }>;
  const cal = data.calibrated[metric] as Record<string, object>;
  const changed = new Set(data.defaultChanged[metric]);
  const keys = [...new Set([...Object.keys(defs), ...Object.keys(ovs), ...Object.keys(cal)])].sort((a, b) =>
    a === "*" ? 1 : b === "*" ? -1 : a.localeCompare(b),
  );
  const rows: Row[] = [];
  for (const key of keys) {
    const def = strip(defs[key]);
    const ov = ovs[key];
    const calibrated = strip(cal[key]);
    const user = strip(ov?.user);
    const effective = user ?? calibrated ?? def;
    if (!effective) continue;
    const label = metric === "time" ? nodeTypeLabel(key) : String(effective.label ?? key);
    const common = { metric, key, label, defaultEntry: def, defaultChanged: changed.has(key) };
    rows.push({
      ...common,
      id: `${metric}|${key}`,
      scope: "user",
      entry: effective,
      source: user ? "user" : calibrated ? "calibrated" : "default",
      overridden: !!user,
    });
    for (const [wf, e] of Object.entries(ov?.workflow ?? {})) {
      rows.push({ ...common, id: `${metric}|${key}|w|${wf}`, scope: "workflow", workflowId: wf, entry: strip(e)!, source: "workflow", overridden: true });
    }
    for (const [wf, nodes] of Object.entries(ov?.node ?? {})) {
      for (const [name, e] of Object.entries(nodes)) {
        rows.push({
          ...common,
          id: `${metric}|${key}|n|${wf}|${name}`,
          scope: "node",
          workflowId: wf,
          nodeName: name,
          entry: strip(e)!,
          source: "node",
          overridden: true,
        });
      }
    }
  }
  return rows;
}

export function matches(row: Row, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [row.key, row.label, row.workflowId ?? "", row.nodeName ?? ""].some((s) => s.toLowerCase().includes(q));
}

/**
 * Parse the draft inputs of an edit. Time inputs are in ms; prices in USD.
 * Returns the new entry or a user-facing error.
 */
export function applyDraft(
  metric: Metric,
  entry: Record<string, unknown>,
  draft: Record<string, string>,
): { ok: true; entry: Record<string, unknown> } | { ok: false; error: string } {
  const next = { ...entry };
  for (const f of valueFields(metric, entry)) {
    const raw = (draft[f.field] ?? "").trim();
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n)) return { ok: false, error: `${f.label}: enter a number` };
    if (n < 0) return { ok: false, error: `${f.label}: must not be negative` };
    next[f.field] = n;
  }
  if (metric === "time" && (next.maxMs as number) < (next.minMs as number)) {
    return { ok: false, error: "max must be at least min" };
  }
  return { ok: true, entry: next };
}
