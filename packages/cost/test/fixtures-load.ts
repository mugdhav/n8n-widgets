// Author: Mugdha Vairagade
// Loads fixtures/ and turns fixtures/test-prices.json into a layered price table.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { LayeredTable, N8nWorkflow } from "@n8n-est/core";
import type { PriceEntry } from "@n8n-est/pricing";

export const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");

export function readJson<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

interface TestEntry {
  provider: string;
  rule: string;
  inputPerMTok?: number;
  outputPerMTok?: number;
  perCall?: number;
  asOf: string;
}
interface TestPrices {
  asOf: string;
  settings: { charsPerToken: number; defaultMaxOutputTokens: number };
  entries: Record<string, TestEntry>;
  free: { types: string[] };
}

export const testPrices = readJson<TestPrices>(join(FIXTURES, "test-prices.json"));

const SOURCE_URL = "https://example.com/test-prices";

/** TEST prices as a layered table (default layer only). */
export function testPriceTable(): LayeredTable<PriceEntry> {
  const entries: Record<string, PriceEntry> = {};
  for (const [key, t] of Object.entries(testPrices.entries)) {
    const common = { provider: t.provider, label: key, source: "default" as const, asOf: t.asOf, sourceUrl: SOURCE_URL };
    if (t.rule === "perToken") {
      entries[key] = { ...common, rule: "perToken", inputPerMTok: t.inputPerMTok!, outputPerMTok: t.outputPerMTok! };
    } else if (t.rule === "perCall") {
      entries[key] = { ...common, rule: "perCall", pricePerCall: t.perCall! };
    } else if (t.rule === "planBased") {
      entries[key] = { ...common, rule: "planBased", note: "plan-based (test)" };
    } else {
      throw new Error(`unhandled test rule ${t.rule}`);
    }
  }
  for (const type of testPrices.free.types) {
    entries[type] = {
      provider: "n8n",
      label: type,
      source: "default",
      asOf: testPrices.asOf,
      sourceUrl: SOURCE_URL,
      rule: "free",
      note: "built-in",
    };
  }
  return { default: entries };
}

export interface ExpectedCost {
  min: number;
  max: number;
  unknownNodes: string[];
  incomplete: boolean;
  flags?: Record<string, string[]>;
}
export interface ExpectedOptions {
  assumedItems?: number;
  subworkflows?: Record<string, string>;
}
export interface Expected {
  fixture: string;
  options?: ExpectedOptions;
  cost: ExpectedCost;
  _variants?: Record<string, { options?: ExpectedOptions; cost?: ExpectedCost }>;
}

export interface IndexEntry {
  file: string;
  expected?: string;
}

export function fixtureIndex(): IndexEntry[] {
  return readJson<{ fixtures: IndexEntry[] }>(join(FIXTURES, "index.json")).fixtures;
}

export function loadWorkflow(path: string): N8nWorkflow {
  return readJson<N8nWorkflow>(path);
}
