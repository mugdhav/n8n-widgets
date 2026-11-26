// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import seed from "./seed.json";
import {
  cloudPlans,
  loadBundled,
  lookupPrice,
  mergeTables,
  priceEntrySchema,
  validatePricing,
  type PriceEntry,
  type PricingTable,
} from "./index.js";

const tokenEntry = (over: Partial<Record<string, unknown>> = {}) => ({
  rule: "perToken",
  provider: "openai",
  label: "Test",
  inputPerMTok: 1,
  outputPerMTok: 2,
  source: "default",
  asOf: "2026-11-26",
  sourceUrl: "https://example.com/pricing",
  ...over,
});

const tableWith = (entries: Record<string, unknown>) => ({
  version: 1,
  generatedAt: "2026-11-26T00:00:00Z",
  currency: "USD",
  entries,
});

describe("bundled seed", () => {
  it("validates against the schema", () => {
    const res = validatePricing(seed);
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
    expect(() => loadBundled()).not.toThrow();
  });

  it("every entry has asOf and an https sourceUrl", () => {
    const t = loadBundled();
    const entries = Object.entries(t.entries);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, e] of entries) {
      expect(e.asOf, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.sourceUrl, key).toMatch(/^https:\/\//);
    }
    for (const [key, p] of Object.entries(cloudPlans(t))) {
      expect(p.asOf, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.sourceUrl, key).toMatch(/^https:\/\//);
    }
  });

  it("covers the v1 providers", () => {
    const t = loadBundled();
    for (const k of [
      "openai:gpt-4o",
      "openai:gpt-4o-mini",
      "openai:gpt-4.1",
      "anthropic:claude-sonnet-5-5",
      "host:ipqualityscore.com",
      "host:ip-api.com",
      "gmail:send",
      "smtp:send",
      "n8n:formTrigger",
      "n8n-cloud:starter",
    ]) {
      expect(lookupPrice(t, k), k).toBeDefined();
    }
    expect(lookupPrice(t, "nope:missing")).toBeUndefined();
    expect(lookupPrice(t, "constructor")).toBeUndefined();
    expect(cloudPlans(t).starter?.includedExecutions).toBeGreaterThan(0);
  });

  it("plan-based and free entries carry a note and no price", () => {
    for (const e of Object.values(loadBundled().entries)) {
      if (e.rule === "planBased" || e.rule === "free") expect(e.note.length).toBeGreaterThan(0);
    }
  });
});

describe("price clamping", () => {
  it("rejects a negative price", () => {
    expect(priceEntrySchema.safeParse(tokenEntry({ inputPerMTok: -0.01 })).success).toBe(false);
    const res = validatePricing(tableWith({ "openai:x": tokenEntry({ outputPerMTok: -1 }) }));
    expect(res.ok).toBe(false);
    expect(res.errors.join("\n")).toContain("outputPerMTok");
  });

  it("rejects a huge price", () => {
    expect(priceEntrySchema.safeParse(tokenEntry({ inputPerMTok: 10_000.01 })).success).toBe(false);
    expect(
      priceEntrySchema.safeParse({ ...tokenEntry(), rule: "perCall", pricePerCall: 1e9 }).success,
    ).toBe(false);
  });

  it("rejects NaN and Infinity, accepts 0 and the bound", () => {
    expect(priceEntrySchema.safeParse(tokenEntry({ inputPerMTok: Number.NaN })).success).toBe(false);
    expect(priceEntrySchema.safeParse(tokenEntry({ inputPerMTok: Infinity })).success).toBe(false);
    expect(priceEntrySchema.safeParse(tokenEntry({ inputPerMTok: 0, outputPerMTok: 10_000 })).success).toBe(true);
  });

  it("rejects missing asOf / sourceUrl, bad keys and unknown rules", () => {
    const noAsOf: Record<string, unknown> = tokenEntry();
    delete noAsOf.asOf;
    const noUrl: Record<string, unknown> = tokenEntry();
    delete noUrl.sourceUrl;
    expect(priceEntrySchema.safeParse(noAsOf).success).toBe(false);
    expect(priceEntrySchema.safeParse(noUrl).success).toBe(false);
    expect(priceEntrySchema.safeParse(tokenEntry({ asOf: "2026-13-40" })).success).toBe(false);
    expect(priceEntrySchema.safeParse(tokenEntry({ rule: "perGuess" })).success).toBe(false);
    expect(validatePricing(tableWith({ "no colon": tokenEntry() })).ok).toBe(false);
  });
});

describe("mergeTables", () => {
  const base = validatePricing(
    tableWith({
      "openai:a": tokenEntry({ asOf: "2026-12-01", inputPerMTok: 3 }),
      "openai:b": tokenEntry({ asOf: "2026-12-01" }),
      "openai:c": tokenEntry({ asOf: "2026-11-01" }),
    }),
  ).table as PricingTable;

  const override = validatePricing(
    tableWith({
      // user override set before the default was updated → defaultChanged
      "openai:a": tokenEntry({ source: "user", asOf: "2026-11-26", inputPerMTok: 9 }),
      // stale default copy → replaced by base
      "openai:b": tokenEntry({ source: "default", asOf: "2026-11-01", inputPerMTok: 7 }),
      // user override newer than default → kept, not reported
      "openai:c": tokenEntry({ source: "user", asOf: "2026-11-26", inputPerMTok: 5 }),
      // user-added key
      "openai:custom": tokenEntry({ source: "user", inputPerMTok: 4 }),
    }),
  ).table as PricingTable;

  const input = (e: PriceEntry | undefined) => (e?.rule === "perToken" ? e.inputPerMTok : undefined);

  it("keeps user overrides and reports keys whose default changed", () => {
    const { table, defaultChanged } = mergeTables(base, override);
    expect(input(table.entries["openai:a"])).toBe(9);
    expect(table.entries["openai:a"]?.source).toBe("user");
    expect(input(table.entries["openai:b"])).toBe(1);
    expect(input(table.entries["openai:c"])).toBe(5);
    expect(input(table.entries["openai:custom"])).toBe(4);
    expect(defaultChanged).toEqual(["openai:a"]);
    expect(validatePricing(table).ok).toBe(true);
  });

  it("does not mutate inputs", () => {
    mergeTables(base, override);
    expect(input(base.entries["openai:a"])).toBe(3);
    expect(base.entries["openai:custom"]).toBeUndefined();
  });
});
