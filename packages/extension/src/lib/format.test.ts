// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { formatBadge, formatMs, formatUsd } from "./format";

describe("formatMs", () => {
  it.each([
    [0, "0.0s"],
    [49, "0.0s"],
    [50, "0.1s"],
    [250, "0.3s"],
    [300, "0.3s"],
    [999.4, "1.0s"],
    [1000, "1.0s"],
    [1900, "1.9s"],
    [5700, "5.7s"],
    [59_960, "60.0s"],
    [65_000, "65.0s"],
    [300_000, "300.0s"],
    [3_720_000, "3720.0s"],
    [Infinity, "∞"],
  ])("%s -> %s", (ms, out) => {
    expect(formatMs(ms)).toBe(out);
  });

  it("never shows ms or minutes", () => {
    for (const ms of [1, 12, 999, 61_000, 7_200_000]) expect(formatMs(ms)).toMatch(/^\d+\.\ds$/);
  });

  it("prefixes floors with ≥", () => {
    expect(formatMs(1900, { floor: true })).toBe("≥ 1.9s");
    expect(formatMs(Infinity, { floor: true })).toBe("≥ ∞");
  });

  it("renders invalid input as a dash", () => {
    expect(formatMs(NaN)).toBe("–");
    expect(formatMs(-5)).toBe("–");
  });
});

describe("formatBadge", () => {
  it("prefixes seconds with +", () => {
    expect(formatBadge(1200)).toBe("+1.2s");
    expect(formatBadge(20)).toBe("+0.0s");
    expect(formatBadge(Infinity)).toBe("+∞");
    expect(formatBadge(NaN)).toBe("–");
  });
});

describe("formatUsd", () => {
  it.each([
    [0, "$0"],
    [0.0016, "$0.0016"],
    [0.00163, "$0.0016"],
    [0.0004, "$0.0004"],
    [0.05, "$0.05"],
    [0.5, "$0.50"],
    [12.345, "$12.35"],
    [1234, "$1,234.00"],
    [0.0000001, "<$0.000001"],
    [Infinity, "∞"],
  ])("%s -> %s", (usd, out) => {
    expect(formatUsd(usd)).toBe(out);
  });

  it("prefixes floors with ≥", () => {
    expect(formatUsd(0.0016, { floor: true })).toBe("≥ $0.0016");
  });

  it("shows a zero floor with cents, never a bare $0 or an invented number", () => {
    expect(formatUsd(0, { floor: true })).toBe("≥ $0.00");
    expect(formatUsd(0)).toBe("$0");
  });
});
