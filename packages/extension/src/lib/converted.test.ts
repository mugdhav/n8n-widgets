// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import type { CurrencyConversion, MetricResult, NodeResult } from "@n8n-est/core";
import { conversionTitle, convertedMarker, formatOriginal, markText, nodeMarker, sourceLabel } from "./converted";

const ECB = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html";
const conv: CurrencyConversion = { from: "EUR", amount: 0.008, rate: 1.09, asOf: "2026-11-26", sourceUrl: ECB };

function node(name: string, flags: NodeResult["flags"] = [], excluded = false): NodeResult {
  return {
    name,
    type: "t",
    min: 0,
    max: 0,
    flags,
    runs: { min: 1, max: 1 },
    total: { min: 0, max: 0 },
    ...(excluded ? { excluded } : {}),
  };
}

function result(perRun?: MetricResult["perRun"], nodes: NodeResult[] = [node("A")]): MetricResult {
  return {
    metric: "cost",
    unit: "USD",
    min: 0,
    max: 0,
    criticalPath: [],
    minPath: [],
    perNode: Object.fromEntries(nodes.map((n) => [n.name, n])),
    unknownNodes: [],
    incomplete: false,
    ...(perRun ? { perRun } : {}),
  };
}

describe("conversionTitle", () => {
  it("matches the design text", () => {
    expect(conversionTitle(conv)).toBe("Converted from €0.0080 at 1 EUR = 1.09 USD (rate as of 2026-11-26, ECB)");
  });

  it("formats the original amount and source", () => {
    expect(formatOriginal(0.016675, "EUR")).toBe("€0.0167");
    expect(formatOriginal(12.5, "EUR")).toBe("€12.50");
    expect(formatOriginal(0.5, "CHF")).toBe("0.5000 CHF");
    expect(sourceLabel("https://example.org/fx")).toBe("example.org");
    expect(sourceLabel(ECB)).toBe("ECB");
  });
});

describe("convertedMarker", () => {
  it("is undefined when nothing was converted", () => {
    expect(convertedMarker(undefined, "total")).toBeUndefined();
    expect(convertedMarker(result(), "total")).toBeUndefined();
    expect(convertedMarker(result({ min: 1, max: 1 }), "perRun")).toBeUndefined();
    expect(convertedMarker(result({ min: 1, max: 1 }), "total")).toBeUndefined();
  });

  it("marks the per-run value and the totals when perRun was converted", () => {
    const m = result({ min: 0.00872, max: 0.00872, converted: conv, flags: ["converted-currency"] });
    const pr = convertedMarker(m, "perRun");
    expect(pr?.title).toBe(conversionTitle(conv));
    expect(pr?.conversion).toEqual(conv);
    expect(convertedMarker(m, "total")?.title).toBe(conversionTitle(conv));
  });

  it("marks the totals when a counted node was converted, not the per-run value", () => {
    const m = result({ min: 1, max: 1 }, [node("A", ["converted-currency"])]);
    expect(convertedMarker(m, "total")?.title).toMatch(/converted to USD/);
    expect(convertedMarker(m, "perRun")).toBeUndefined();
    expect(nodeMarker(m.perNode.A!)).toBeDefined();
    expect(nodeMarker(node("B", ["converted-currency"], true))).toBeUndefined();
    expect(convertedMarker(result(undefined, [node("B", ["converted-currency"], true)]), "total")).toBeUndefined();
  });

  it("adds the asterisk only when marked", () => {
    expect(markText("$0.0087", { title: "x" })).toBe("$0.0087*");
    expect(markText("$0.0087", undefined)).toBe("$0.0087");
  });
});
