// Author: Mugdha Vairagade
// Zod schemas for stored and imported overrides, plus clamping to sane ranges.
// Every object is strict: unknown fields are rejected, not silently dropped.
import { z } from "zod";
import {
  MAX_PRICE,
  freeSchema,
  perCallSchema,
  perCharSchema,
  perItemSchema,
  perTokenSchema,
  perUnitSchema,
  planBasedSchema,
  priceKeySchema,
  type PriceEntry,
} from "@n8n-est/pricing";
import type { FloorEntry } from "@n8n-est/time";

/** Upper bound for any time value: 24 h in ms. */
export const MAX_TIME_MS = 24 * 60 * 60 * 1000;

export type Metric = "time" | "cost";
export type Scope = "node" | "workflow" | "user";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A time override as stored: a FloorEntry without `source` (the layer says where it came from). */
export type TimeOverride = Omit<FloorEntry, "source">;
/** A price override as stored: a PriceEntry without `source`. */
export type CostOverride = DistributiveOmit<PriceEntry, "source">;

export interface EntryFor {
  time: TimeOverride;
  cost: CostOverride;
}

/** Shallow copy without `source` (stored entries never carry it; the layer does). */
export function withoutSource(e: object): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...(e as Record<string, unknown>) };
  delete copy.source;
  return copy;
}

/* ---------- keys ---------- */

/** n8n node type (`n8n-nodes-base.httpRequest`, `@n8n/n8n-nodes-langchain.agent`) or `*`. */
export const nodeTypeKeySchema = z
  .string()
  .max(200)
  .regex(/^(\*|[A-Za-z0-9@][A-Za-z0-9@._\-/]*)$/, { message: "not a node type" });

export const workflowIdSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, { message: "not a workflow id" });

export const nodeNameSchema = z.string().min(1).max(256).regex(/^[^\u0000-\u001f]+$/, { message: "not a node name" });

export const hostSchema = z
  .string()
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/, {
    message: "not a host name",
  });

export const keySchema: Record<Metric, z.ZodType<string>> = { time: nodeTypeKeySchema, cost: priceKeySchema };

/* ---------- entries ---------- */

const ms = z.number();

export const timeOverrideSchema = z.strictObject({
  rule: z.enum(["fixed", "perItem", "fromParam"]),
  minMs: ms,
  maxMs: ms,
  note: z.string().max(500).optional(),
  param: z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_$][A-Za-z0-9_$.]*$/, { message: "param must be a dot path" })
    .optional(),
  unitMs: ms.optional(),
});

const noSource = <T extends z.ZodObject>(s: T) => s.omit({ source: true }).strict();

export const costOverrideSchema = z.discriminatedUnion("rule", [
  noSource(perTokenSchema),
  noSource(perCallSchema),
  noSource(perCharSchema),
  noSource(perUnitSchema),
  noSource(perItemSchema),
  noSource(planBasedSchema),
  noSource(freeSchema),
]);

const entrySchema: Record<Metric, z.ZodType> = { time: timeOverrideSchema, cost: costOverrideSchema };

/* ---------- shards ---------- */

/** The overrides for ONE lookup key (node type or price key) on one host. */
export interface Shard<E> {
  user?: E;
  /** workflowId -> entry */
  workflow?: Record<string, E>;
  /** workflowId -> nodeName -> entry */
  node?: Record<string, Record<string, E>>;
}

export function shardSchema(metric: Metric) {
  const e = entrySchema[metric];
  return z.strictObject({
    user: e.optional(),
    workflow: z.record(workflowIdSchema, e).optional(),
    node: z.record(workflowIdSchema, z.record(nodeNameSchema, e)).optional(),
  });
}

export const EXPORT_FORMAT = "n8n-est-overrides";
export const EXPORT_FORMAT_VERSION = 1;

export const exportSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.literal(EXPORT_FORMAT_VERSION),
  host: z.string().max(253).optional(),
  exportedAt: z.string().max(40).optional(),
  tableVersion: z.strictObject({ time: z.number().int().nonnegative(), cost: z.number().int().nonnegative() }).optional(),
  time: z.record(nodeTypeKeySchema, shardSchema("time")).optional(),
  cost: z.record(priceKeySchema, shardSchema("cost")).optional(),
});

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  formatVersion: typeof EXPORT_FORMAT_VERSION;
  host: string;
  exportedAt: string;
  tableVersion: { time: number; cost: number };
  time: Record<string, Shard<TimeOverride>>;
  cost: Record<string, Shard<CostOverride>>;
}

/* ---------- clamping ---------- */

const clampNum = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const PRICE_FIELDS = [
  "inputPerMTok",
  "outputPerMTok",
  "cachedInputPerMTok",
  "pricePerCall",
  "pricePerMChar",
  "pricePerUnit",
  "pricePerItem",
] as const;

/**
 * Clamp numbers in a raw (not yet validated) entry to sane ranges. Non-numbers are left
 * alone so the schema reports them. Returns the clamped copy and what changed.
 */
export function clampRaw(metric: Metric, raw: unknown, path: string): { value: unknown; clamped: string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { value: raw, clamped: [] };
  const v: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const clamped: string[] = [];
  const fix = (field: string, lo: number, hi: number) => {
    const n = v[field];
    if (typeof n !== "number" || !Number.isFinite(n)) return;
    const c = clampNum(n, lo, hi);
    if (c !== n) {
      clamped.push(`${path}.${field}: ${n} -> ${c}`);
      v[field] = c;
    }
  };
  if (metric === "time") {
    fix("minMs", 0, MAX_TIME_MS);
    fix("maxMs", 0, MAX_TIME_MS);
    fix("unitMs", 0, MAX_TIME_MS);
    if (typeof v.minMs === "number" && typeof v.maxMs === "number" && v.maxMs < v.minMs) {
      clamped.push(`${path}.maxMs: ${v.maxMs} -> ${v.minMs} (max below min)`);
      v.maxMs = v.minMs;
    }
  } else {
    for (const f of PRICE_FIELDS) fix(f, 0, MAX_PRICE);
  }
  return { value: v, clamped };
}

export type ParseResult<T> = { ok: true; value: T; clamped: string[] } | { ok: false; errors: string[] };

function issues(err: z.ZodError, prefix: string): string[] {
  return err.issues.map((i) => {
    const p = [prefix, ...i.path.map(String)].filter(Boolean).join(".");
    return `${p || "(root)"}: ${i.message}`;
  });
}

/** Clamp then validate one entry. */
export function parseEntry<M extends Metric>(metric: M, raw: unknown, path = "entry"): ParseResult<EntryFor[M]> {
  const { value, clamped } = clampRaw(metric, raw, path);
  const res = entrySchema[metric].safeParse(value);
  if (!res.success) return { ok: false, errors: issues(res.error, path) };
  return { ok: true, value: res.data as EntryFor[M], clamped };
}

/** Clamp every entry in a raw shard, in place on a copy. */
function clampShard(metric: Metric, raw: unknown, path: string): { value: unknown; clamped: string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { value: raw, clamped: [] };
  const s: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const clamped: string[] = [];
  const one = (r: unknown, p: string) => {
    const c = clampRaw(metric, r, p);
    clamped.push(...c.clamped);
    return c.value;
  };
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  if ("user" in s) s.user = one(s.user, `${path}.user`);
  if (isObj(s.workflow)) {
    s.workflow = Object.fromEntries(Object.entries(s.workflow).map(([w, e]) => [w, one(e, `${path}.workflow.${w}`)]));
  }
  if (isObj(s.node)) {
    s.node = Object.fromEntries(
      Object.entries(s.node).map(([w, nodes]) => [
        w,
        isObj(nodes)
          ? Object.fromEntries(Object.entries(nodes).map(([n, e]) => [n, one(e, `${path}.node.${w}.${n}`)]))
          : nodes,
      ]),
    );
  }
  return { value: s, clamped };
}

/** Clamp then validate a whole export file. */
export function parseExport(raw: unknown): ParseResult<z.infer<typeof exportSchema>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["(root): expected a JSON object"] };
  const doc: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const clamped: string[] = [];
  for (const metric of ["time", "cost"] as const) {
    const section = doc[metric];
    if (!section || typeof section !== "object" || Array.isArray(section)) continue;
    doc[metric] = Object.fromEntries(
      Object.entries(section).map(([k, shard]) => {
        const c = clampShard(metric, shard, `${metric}.${k}`);
        clamped.push(...c.clamped);
        return [k, c.value];
      }),
    );
  }
  const res = exportSchema.safeParse(doc);
  if (!res.success) return { ok: false, errors: issues(res.error, "") };
  return { ok: true, value: res.data, clamped };
}
