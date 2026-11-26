// Author: Mugdha Vairagade
// Versioned pricing table: schema, bundled seed, validation, lookup and merge.
import { pricingTableSchema, type CloudPlan, type FxRates, type PriceEntry, type PricingTable } from "./schema.js";
import seed from "./seed.json";

export * from "./schema.js";

export type ValidationResult =
  | { ok: true; table: PricingTable; errors: [] }
  | { ok: false; table: undefined; errors: string[] };

/** Validate unknown JSON (bundled, remote or user-imported) against the pricing schema. */
export function validatePricing(json: unknown): ValidationResult {
  const parsed = pricingTableSchema.safeParse(json);
  if (parsed.success) return { ok: true, table: parsed.data, errors: [] };
  const errors = parsed.error.issues.map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`);
  return { ok: false, table: undefined, errors };
}

let bundled: PricingTable | undefined;

/** The pricing table shipped with this release, validated. Throws if the bundled seed is invalid (a build bug). */
export function loadBundled(): PricingTable {
  if (bundled) return bundled;
  const res = validatePricing(seed);
  if (!res.ok) throw new Error(`bundled pricing seed is invalid:\n${res.errors.join("\n")}`);
  bundled = res.table;
  return bundled;
}

/** n8n Cloud plans from the bundled table (plan price and included executions). */
export function cloudPlans(table: PricingTable = loadBundled()): Record<string, CloudPlan> {
  return table.cloudPlans ?? {};
}

/** A value converted to USD: the original amount and the rate used (same shape as core `CurrencyConversion`). */
export interface Conversion {
  /** ISO 4217 code of the original currency. */
  from: string;
  /** Original amount, in `from`. */
  amount: number;
  /** 1 `from` = `rate` USD. */
  rate: number;
  asOf: string;
  sourceUrl: string;
}

export interface UsdAmount {
  usd: number;
  /** Present only when the input currency was not USD. */
  converted?: Conversion;
}

/**
 * Convert `amount` in `currency` to USD with `fxRates` (key `<CURRENCY>/USD`), taken from a
 * pricing table (default: bundled) or passed directly. USD passes through with no `converted`.
 * Throws if no rate is known: a value in another currency must never be shown as USD unconverted.
 */
export function convertToUsd(
  amount: number,
  currency: string,
  table: Pick<PricingTable, "fxRates"> | FxRates = loadBundled(),
): UsdAmount {
  const cur = currency.toUpperCase();
  if (cur === "USD") return { usd: amount };
  const isTable = "fxRates" in table || "entries" in table;
  const rates = isTable ? (table as Pick<PricingTable, "fxRates">).fxRates : (table as FxRates);
  const key = `${cur}/USD`;
  const fx = rates && Object.hasOwn(rates, key) ? rates[key] : undefined;
  if (!fx) throw new Error(`no exchange rate for ${key} in the pricing table`);
  return {
    usd: amount * fx.rate,
    converted: { from: cur, amount, rate: fx.rate, asOf: fx.asOf, sourceUrl: fx.sourceUrl },
  };
}

/** Exact-key lookup, e.g. `lookupPrice(t, "openai:gpt-4o-mini")`. */
export function lookupPrice(table: PricingTable, key: string): PriceEntry | undefined {
  return Object.hasOwn(table.entries, key) ? table.entries[key] : undefined;
}

export interface MergeResult {
  table: PricingTable;
  /**
   * Keys where the override (user or calibrated) value was kept, but the base default
   * has been updated since (base `asOf` is newer than the override's `asOf`).
   * Drives the "default changed" hint.
   */
  defaultChanged: string[];
}

const isOwned = (e: PriceEntry) => e.source === "user" || e.source === "calibrated";

/**
 * Merge an override table (e.g. the user's stored table) onto a base table (bundled or remote defaults).
 * - user / calibrated entries in the override are kept, including keys the base does not have;
 * - default / remote entries in the override are stale copies and are replaced by the base;
 * - version, generatedAt, cloudPlans and fxRates come from the base.
 */
export function mergeTables(base: PricingTable, override: PricingTable): MergeResult {
  const entries: Record<string, PriceEntry> = { ...base.entries };
  const defaultChanged: string[] = [];
  for (const [key, entry] of Object.entries(override.entries)) {
    if (!isOwned(entry)) continue;
    const def = base.entries[key];
    if (def && def.asOf > entry.asOf) defaultChanged.push(key);
    entries[key] = entry;
  }
  return { table: { ...base, entries }, defaultChanged: defaultChanged.sort() };
}

/** Minimal fetch shape so this package needs no DOM lib. */
export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * TODO(W4-A): fetch the remote pricing JSON, validate it, fall back to the bundled table on any error.
 * Signature only; not implemented in W1-B.
 */
export async function fetchRemote(_url: string, _fetchImpl: FetchLike): Promise<ValidationResult> {
  throw new Error("fetchRemote is not implemented yet (W4-A)");
}
