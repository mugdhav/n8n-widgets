// Author: Mugdha Vairagade
// Layered override store for the time floors and the price table.
//
// chrome.storage.sync (small, synced across the user's browsers):
//   meta:<host>                    { lastUsed: epoch ms, tableVersion: { time, cost } }
//   ov:<host>:time:<nodeType>      StoredShard<TimeOverride>
//   ov:<host>:cost:<priceKey>      StoredShard<CostOverride>
// chrome.storage.local (larger, this browser only):
//   cal:<host>:time                Record<nodeType, TimeOverride>   (calibrated, from execution history)
//   cal:<host>:cost                Record<priceKey, CostOverride>
//
// One sync item per lookup key keeps every item far below the 8 KB per-item quota; each
// write is checked against per-item, total and item-count budgets before it happens.
//
// This module never stores or reads credentials or API keys.
import type { LayeredTable } from "@n8n-est/core";
import { loadBundled, type PriceEntry } from "@n8n-est/pricing";
import { DEFAULT_FLOORS, TIME_TABLE_VERSION, type FloorEntry, type FloorTable } from "@n8n-est/time";
import { ITEMS_BUDGET, ITEM_BUDGET, TOTAL_BUDGET, itemBytes, type StorageBackend } from "./backend";
import {
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  hostSchema,
  keySchema,
  nodeNameSchema,
  parseEntry,
  parseExport,
  shardSchema,
  workflowIdSchema,
  type CostOverride,
  type EntryFor,
  type ExportFile,
  type Metric,
  type Scope,
  type Shard,
  type TimeOverride,
  withoutSource,
} from "./schema";

export const METRICS: readonly Metric[] = ["time", "cost"];

/** Built-in defaults the store layers overrides on. Injectable for tests. */
export interface DefaultTables {
  time: FloorTable;
  timeVersion: number;
  cost: Partial<Record<string, PriceEntry>>;
  costVersion: number;
}

export function bundledDefaults(): DefaultTables {
  const pricing = loadBundled();
  return { time: DEFAULT_FLOORS, timeVersion: TIME_TABLE_VERSION, cost: pricing.entries, costVersion: pricing.version };
}

/** A shard as stored: the overrides plus the table version and default fingerprint at write time. */
export interface StoredShard<E> extends Shard<E> {
  /** Table version of the defaults when this shard was last written. */
  tv: number;
  /** Fingerprint of the default entry when this shard was last written (null: no default existed). */
  base: string | null;
}

export interface OverrideContext {
  workflowId?: string;
  nodeName?: string;
}

export interface HostInfo {
  host: string;
  /** Epoch ms of the last write or touch; 0 when unknown. */
  lastUsed: number;
}

export interface Layers {
  time: LayeredTable<FloorEntry>;
  cost: LayeredTable<PriceEntry>;
  /** Keys whose default changed in a newer release while the user kept an override. */
  defaultChanged: Record<Metric, string[]>;
}

export interface HostOverrides {
  time: Record<string, Shard<TimeOverride>>;
  cost: Record<string, Shard<CostOverride>>;
  calibrated: { time: Record<string, TimeOverride>; cost: Record<string, CostOverride> };
  defaultChanged: Record<Metric, string[]>;
}

export type ImportResult =
  | { ok: true; written: number; clamped: string[] }
  | { ok: false; errors: string[] };

export class StorageQuotaError extends Error {
  override name = "StorageQuotaError";
}

/* ---------- keys ---------- */

export const metaKey = (host: string) => `meta:${host}`;
export const shardPrefix = (host: string, metric: Metric) => `ov:${host}:${metric}:`;
export const shardKey = (host: string, metric: Metric, key: string) => `${shardPrefix(host, metric)}${key}`;
export const calibratedKey = (host: string, metric: Metric) => `cal:${host}:${metric}`;

/** Lower-case and validate a host. Throws on anything that is not a plain host[:port]. */
export function normalizeHost(host: string): string {
  const h = host.trim().toLowerCase();
  const res = hostSchema.safeParse(h);
  if (!res.success) throw new Error(`invalid host: ${JSON.stringify(host)}`);
  return h;
}

/* ---------- fingerprints ---------- */

const NON_VALUE_FIELDS = new Set(["source", "note", "notes", "label", "provider", "asOf", "sourceUrl"]);

function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(",")}}`;
}

/** Short hash (FNV-1a, 32 bit) of an entry's value fields; labels, notes and dates do not count. */
export function fingerprint(entry: object | undefined): string | null {
  if (!entry) return null;
  const values = Object.fromEntries(Object.entries(entry).filter(([k]) => !NON_VALUE_FIELDS.has(k)));
  const s = stable(values);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/* ---------- helpers ---------- */

const own = <T>(o: Partial<Record<string, T>> | undefined, k: string): T | undefined =>
  o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

function isEmpty<E>(s: Shard<E>): boolean {
  return !s.user && !Object.keys(s.workflow ?? {}).length && !Object.keys(s.node ?? {}).length;
}

function stripMeta<E>(s: StoredShard<E>): Shard<E> {
  const out: Shard<E> = {};
  if (s.user) out.user = s.user;
  if (s.workflow && Object.keys(s.workflow).length) out.workflow = s.workflow;
  if (s.node && Object.keys(s.node).length) out.node = s.node;
  return out;
}

/** Read a stored shard defensively: anything malformed is ignored rather than trusted. */
function readShard<E>(metric: Metric, raw: unknown): StoredShard<E> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const { tv, base, ...rest } = raw as Record<string, unknown>;
  const res = shardSchema(metric).safeParse(rest);
  if (!res.success) return undefined;
  return {
    ...(res.data as Shard<E>),
    tv: typeof tv === "number" ? tv : 0,
    base: typeof base === "string" ? base : null,
  };
}

function requireCtx(scope: Scope, ctx: OverrideContext | undefined): { workflowId?: string; nodeName?: string } {
  if (scope === "user") return {};
  const w = workflowIdSchema.safeParse(ctx?.workflowId);
  if (!w.success) throw new Error(`scope "${scope}" needs a valid workflowId`);
  if (scope === "workflow") return { workflowId: w.data };
  const n = nodeNameSchema.safeParse(ctx?.nodeName);
  if (!n.success) throw new Error(`scope "node" needs a valid nodeName`);
  return { workflowId: w.data, nodeName: n.data };
}

/* ---------- store ---------- */

export function createOverrideStore(backend: StorageBackend, defaults: DefaultTables = bundledDefaults()) {
  const version = (m: Metric) => (m === "time" ? defaults.timeVersion : defaults.costVersion);
  const defaultOf = (m: Metric, key: string): object | undefined =>
    m === "time" ? own(defaults.time, key) : own(defaults.cost, key);

  // Serialise writes from this page so read-modify-write cycles do not interleave.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => undefined);
    return next;
  };

  function changed(m: Metric, key: string, s: StoredShard<unknown>): boolean {
    return s.tv < version(m) && s.base !== fingerprint(defaultOf(m, key));
  }

  function freshMeta(m: Metric, key: string) {
    return { tv: version(m), base: fingerprint(defaultOf(m, key)) };
  }

  async function readHost(host: string) {
    const all = await backend.sync.getAll();
    const shards: Record<Metric, Record<string, StoredShard<unknown>>> = { time: {}, cost: {} };
    for (const m of METRICS) {
      const prefix = shardPrefix(host, m);
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith(prefix)) continue;
        const s = readShard(m, v);
        if (s) shards[m][k.slice(prefix.length)] = s;
      }
    }
    return { all, shards };
  }

  async function readCalibrated(host: string) {
    const got = await backend.local.get(METRICS.map((m) => calibratedKey(host, m)));
    const out = { time: {} as Record<string, TimeOverride>, cost: {} as Record<string, CostOverride> };
    for (const m of METRICS) {
      const raw = got[calibratedKey(host, m)];
      if (!raw || typeof raw !== "object") continue;
      for (const [k, e] of Object.entries(raw as Record<string, unknown>)) {
        if (!keySchema[m].safeParse(k).success) continue;
        const p = parseEntry(m, e);
        if (p.ok) (out[m] as Record<string, unknown>)[k] = p.value;
      }
    }
    return out;
  }

  /** Check budgets for writing `items` (and removing `removed`), given the current contents. */
  function checkBudget(all: Record<string, unknown>, items: Record<string, unknown>, removed: string[] = []) {
    for (const [k, v] of Object.entries(items)) {
      const b = itemBytes(k, v);
      if (b > ITEM_BUDGET) {
        throw new StorageQuotaError(`too many overrides for ${k} (${b} bytes, limit ${ITEM_BUDGET}); reset some first`);
      }
    }
    const next = { ...all, ...items };
    for (const k of removed) delete next[k];
    const total = Object.entries(next).reduce((n, [k, v]) => n + itemBytes(k, v), 0);
    if (total > TOTAL_BUDGET) {
      throw new StorageQuotaError(`synced storage is full (${total} bytes, limit ${TOTAL_BUDGET}); reset some overrides first`);
    }
    if (Object.keys(next).length > ITEMS_BUDGET) {
      throw new StorageQuotaError(`too many synced items (limit ${ITEMS_BUDGET}); reset some overrides first`);
    }
  }

  function metaValue(now: number) {
    return { lastUsed: now, tableVersion: { time: defaults.timeVersion, cost: defaults.costVersion } };
  }

  /** Hosts with stored data, most recently used first. */
  async function listHosts(): Promise<HostInfo[]> {
    const all = await backend.sync.getAll();
    const hosts = new Map<string, number>();
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith("meta:")) {
        const h = k.slice(5);
        const lu = (v as { lastUsed?: unknown } | null)?.lastUsed;
        hosts.set(h, Math.max(hosts.get(h) ?? 0, typeof lu === "number" ? lu : 0));
      } else if (k.startsWith("ov:")) {
        const m = /^ov:(.+?):(time|cost):/.exec(k);
        if (m?.[1] && !hosts.has(m[1])) hosts.set(m[1], 0);
      }
    }
    return [...hosts]
      .filter(([h]) => hostSchema.safeParse(h).success)
      .map(([host, lastUsed]) => ({ host, lastUsed }))
      .sort((a, b) => b.lastUsed - a.lastUsed || a.host.localeCompare(b.host));
  }

  /** Mark a host as recently used (call when the estimator runs on it). */
  function touchHost(hostIn: string, now = Date.now()): Promise<void> {
    const host = normalizeHost(hostIn);
    return serial(async () => {
      const all = await backend.sync.getAll();
      const items = { [metaKey(host)]: metaValue(now) };
      checkBudget(all, items);
      await backend.sync.set(items);
    });
  }

  /** The layered tables for one workflow on one host, ready for the time and cost metrics. */
  async function loadLayers(hostIn: string, workflowId?: string): Promise<Layers> {
    const host = normalizeHost(hostIn);
    const [{ shards }, cal] = await Promise.all([readHost(host), readCalibrated(host)]);
    const defaultChanged: Record<Metric, string[]> = { time: [], cost: [] };

    const time: LayeredTable<FloorEntry> = { default: { ...defaults.time }, user: {}, workflow: {}, node: {} };
    const cost: LayeredTable<PriceEntry> = { default: { ...defaults.cost }, user: {}, workflow: {}, node: {} };
    time.calibrated = Object.fromEntries(
      Object.entries(cal.time).map(([k, e]) => [k, { ...e, source: "calibrated" } as FloorEntry]),
    );
    cost.calibrated = Object.fromEntries(
      Object.entries(cal.cost).map(([k, e]) => [k, { ...e, source: "calibrated" } as PriceEntry]),
    );

    for (const [key, s] of Object.entries(shards.time) as Array<[string, StoredShard<TimeOverride>]>) {
      if (changed("time", key, s)) defaultChanged.time.push(key);
      if (s.user) time.user![key] = { ...s.user, source: "user" };
      const w = workflowId ? own(s.workflow, workflowId) : undefined;
      if (w) time.workflow![key] = { ...w, source: "workflow" };
      const nodes = workflowId ? own(s.node, workflowId) : undefined;
      for (const [name, e] of Object.entries(nodes ?? {})) time.node![name] = { ...e, source: "node" };
    }
    // PriceEntry.source has no "node"/"workflow"; the layer itself carries that, so mark them "user".
    for (const [key, s] of Object.entries(shards.cost) as Array<[string, StoredShard<CostOverride>]>) {
      if (changed("cost", key, s)) defaultChanged.cost.push(key);
      if (s.user) cost.user![key] = { ...s.user, source: "user" } as PriceEntry;
      const w = workflowId ? own(s.workflow, workflowId) : undefined;
      if (w) cost.workflow![key] = { ...w, source: "user" } as PriceEntry;
      const nodes = workflowId ? own(s.node, workflowId) : undefined;
      for (const [name, e] of Object.entries(nodes ?? {})) cost.node![name] = { ...e, source: "user" } as PriceEntry;
    }
    defaultChanged.time.sort();
    defaultChanged.cost.sort();
    return { time, cost, defaultChanged };
  }

  /** Every override on a host, all workflows, for the options page. */
  async function listOverrides(hostIn: string): Promise<HostOverrides> {
    const host = normalizeHost(hostIn);
    const [{ shards }, calibrated] = await Promise.all([readHost(host), readCalibrated(host)]);
    const defaultChanged: Record<Metric, string[]> = { time: [], cost: [] };
    const out = { time: {}, cost: {} } as Pick<HostOverrides, "time" | "cost">;
    for (const m of METRICS) {
      for (const [key, s] of Object.entries(shards[m])) {
        if (changed(m, key, s)) defaultChanged[m].push(key);
        (out[m] as Record<string, unknown>)[key] = stripMeta(s);
      }
      defaultChanged[m].sort();
    }
    return { ...out, calibrated, defaultChanged };
  }

  function mutate<M extends Metric>(
    hostIn: string,
    metric: M,
    keyIn: string,
    fn: (s: Shard<EntryFor[M]>) => void,
  ): Promise<void> {
    const host = normalizeHost(hostIn);
    const k = keySchema[metric].safeParse(keyIn);
    if (!k.success) return Promise.reject(new Error(`invalid ${metric} key: ${JSON.stringify(keyIn)}`));
    const key = k.data;
    return serial(async () => {
      const all = await backend.sync.getAll();
      const sk = shardKey(host, metric, key);
      const current = readShard<EntryFor[M]>(metric, all[sk]);
      const s: Shard<EntryFor[M]> = current ? stripMeta(current) : {};
      fn(s);
      const meta = { [metaKey(host)]: metaValue(Date.now()) };
      if (isEmpty(s)) {
        if (!current) return;
        await backend.sync.remove([sk]);
        await backend.sync.set(meta);
        return;
      }
      const items = { [sk]: { ...stripMeta(s as StoredShard<EntryFor[M]>), ...freshMeta(metric, key) }, ...meta };
      checkBudget(all, items);
      await backend.sync.set(items);
    });
  }

  /**
   * Set one override. `key` is the node type (time) or price key (cost); `ctx.workflowId`
   * is required for "workflow" and "node", `ctx.nodeName` for "node". The entry is
   * clamped and validated; returns what was clamped.
   */
  async function setOverride<M extends Metric>(
    host: string,
    metric: M,
    scope: Scope,
    key: string,
    entry: EntryFor[M] | (EntryFor[M] & { source?: unknown }),
    ctx?: OverrideContext,
  ): Promise<{ clamped: string[] }> {
    const parsed = parseEntry(metric, withoutSource(entry));
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const c = requireCtx(scope, ctx);
    await mutate(host, metric, key, (s) => {
      if (scope === "user") s.user = parsed.value;
      else if (scope === "workflow") s.workflow = { ...s.workflow, [c.workflowId!]: parsed.value };
      else s.node = { ...s.node, [c.workflowId!]: { ...s.node?.[c.workflowId!], [c.nodeName!]: parsed.value } };
    });
    return { clamped: parsed.clamped };
  }

  /** Remove one override, falling back to the next layer (eventually the default). */
  function resetOverride(host: string, metric: Metric, scope: Scope, key: string, ctx?: OverrideContext): Promise<void> {
    const c = requireCtx(scope, ctx);
    return mutate(host, metric, key, (s) => {
      if (scope === "user") delete s.user;
      else if (scope === "workflow") {
        if (s.workflow) delete s.workflow[c.workflowId!];
      } else if (s.node?.[c.workflowId!]) {
        delete s.node[c.workflowId!]![c.nodeName!];
        if (!Object.keys(s.node[c.workflowId!]!).length) delete s.node[c.workflowId!];
      }
    });
  }

  /** All overrides of a host as a JSON string (no calibrated data, no secrets: there are none here). */
  async function exportJson(hostIn: string, now = new Date()): Promise<string> {
    const host = normalizeHost(hostIn);
    const o = await listOverrides(host);
    const file: ExportFile = {
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      host,
      exportedAt: now.toISOString(),
      tableVersion: { time: defaults.timeVersion, cost: defaults.costVersion },
      time: o.time,
      cost: o.cost,
    };
    return JSON.stringify(file, null, 2);
  }

  /**
   * Import an export file into `host` (the file's own host is informational, so a file
   * can be moved between workspaces). Merges: imported scopes replace the same scopes,
   * other stored overrides stay. All-or-nothing: on any error nothing is written.
   */
  async function importJson(hostIn: string, json: string | unknown): Promise<ImportResult> {
    let host: string;
    try {
      host = normalizeHost(hostIn);
    } catch (e) {
      return { ok: false, errors: [(e as Error).message] };
    }
    let raw: unknown = json;
    if (typeof json === "string") {
      try {
        raw = JSON.parse(json);
      } catch (e) {
        return { ok: false, errors: [`not valid JSON: ${(e as Error).message}`] };
      }
    }
    const parsed = parseExport(raw);
    if (!parsed.ok) return parsed;
    const doc = parsed.value;
    return serial(async () => {
      const all = await backend.sync.getAll();
      const items: Record<string, unknown> = {};
      for (const m of METRICS) {
        for (const [key, incoming] of Object.entries((doc[m] ?? {}) as Record<string, Shard<unknown>>)) {
          const sk = shardKey(host, m, key);
          const cur = readShard<unknown>(m, all[sk]);
          const s: Shard<unknown> = cur ? stripMeta(cur) : {};
          if (incoming.user) s.user = incoming.user;
          if (incoming.workflow) s.workflow = { ...s.workflow, ...incoming.workflow };
          if (incoming.node) {
            s.node = { ...s.node };
            for (const [w, nodes] of Object.entries(incoming.node)) s.node[w] = { ...s.node[w], ...nodes };
          }
          if (isEmpty(s)) continue;
          items[sk] = { ...stripMeta(s as StoredShard<unknown>), ...freshMeta(m, key) };
        }
      }
      const written = Object.keys(items).length;
      items[metaKey(host)] = metaValue(Date.now());
      try {
        checkBudget(all, items);
      } catch (e) {
        return { ok: false as const, errors: [(e as Error).message] };
      }
      await backend.sync.set(items);
      return { ok: true as const, written, clamped: parsed.clamped };
    });
  }

  /** Replace the calibrated table for a host (chrome.storage.local). */
  async function setCalibrated<M extends Metric>(
    hostIn: string,
    metric: M,
    table: Record<string, EntryFor[M]>,
  ): Promise<void> {
    const host = normalizeHost(hostIn);
    const clean: Record<string, unknown> = {};
    for (const [k, e] of Object.entries(table)) {
      if (!keySchema[metric].safeParse(k).success) throw new Error(`invalid ${metric} key: ${JSON.stringify(k)}`);
      const p = parseEntry(metric, withoutSource(e), k);
      if (!p.ok) throw new Error(p.errors.join("\n"));
      clean[k] = p.value;
    }
    await backend.local.set({ [calibratedKey(host, metric)]: clean });
  }

  return {
    defaults,
    listHosts,
    touchHost,
    loadLayers,
    listOverrides,
    setOverride,
    resetOverride,
    exportJson,
    importJson,
    setCalibrated,
  };
}

export type OverrideStore = ReturnType<typeof createOverrideStore>;
