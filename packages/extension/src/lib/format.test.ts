// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { formatMs, formatUsd } from "./format";

describe("formatMs", () => {
  it.each([
    [0, "0ms"],
    [250, "250ms"],
    [999.4, "999ms"],
    [1000, "1.0s"],
    [1900, "1.9s"],
    [5700, "5.7s"],
    [59_960, "1m 0s"],
    [65_000, "1m 5s"],
    [3_720_000, "1h 2m"],
    [Infinity, "∞"],
  ])("%s -> %s", (ms, out) => {
    expect(formatMs(ms)).toBe(out);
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
});
