// Author: Mugdha Vairagade
// Adapter: fixtures/test-profile.json -> FloorTable + TimeSettings.

import type { FloorEntry, FloorTable, TimeSettings } from "../src/index.js";

interface ProfileEntry {
  rule: string;
  minMs?: number;
  maxMs?: number;
  note?: string;
  humanInTheLoop?: unknown;
}
export interface TestProfile {
  settings: {
    unknownTypeFloor: { minMs: number; maxMs: number };
    expressionFallbackFloor: { minMs: number; maxMs: number };
    httpDefaultTimeoutMs: number;
    retryDefaults: { maxTries: number; waitBetweenTries: number };
  };
  entries: Record<string, ProfileEntry>;
}

export function profileToTable(profile: TestProfile): { table: FloorTable; settings: Partial<TimeSettings> } {
  const table: FloorTable = {};
  for (const [type, e] of Object.entries(profile.entries)) {
    let entry: FloorEntry;
    if (e.rule === "subNode") {
      entry = { rule: "fixed", minMs: 0, maxMs: 0, source: "default" };
    } else if (e.rule === "fromParam" || e.humanInTheLoop !== undefined) {
      // Wait, HTTP Request and Form use the built-in fromParam handlers.
      const min = e.minMs ?? 0;
      entry = { rule: "fromParam", minMs: min, maxMs: e.maxMs ?? min, source: "default" };
    } else {
      entry = { rule: e.rule as FloorEntry["rule"], minMs: e.minMs ?? 0, maxMs: e.maxMs ?? 0, source: "default" };
    }
    table[type] = entry;
  }
  const u = profile.settings.unknownTypeFloor;
  table["*"] = { rule: "fixed", minMs: u.minMs, maxMs: u.maxMs, source: "default" };
  return {
    table,
    settings: {
      httpDefaultTimeoutMs: profile.settings.httpDefaultTimeoutMs,
      retryDefaults: profile.settings.retryDefaults,
      expressionFallback: profile.settings.expressionFallbackFloor,
    },
  };
}
