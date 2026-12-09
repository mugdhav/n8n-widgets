// Author: Mugdha Vairagade
// Value formatting for the pill, panel, and badges. Pure functions.

export interface FormatOptions {
  /** Prefix with "≥ " to mark the value as a floor. */
  floor?: boolean;
}

const GE = "≥ ";
const INF = "∞";

function prefix(text: string, opts?: FormatOptions): string {
  return opts?.floor ? GE + text : text;
}

/**
 * Milliseconds to seconds with one decimal. The UI never shows ms or minutes.
 *   250 -> "0.3s", 1900 -> "1.9s", 300000 -> "300.0s", 49 -> "0.0s", Infinity -> "∞".
 */
export function formatMs(ms: number, opts?: FormatOptions): string {
  if (ms === Infinity) return prefix(INF, opts);
  if (!Number.isFinite(ms) || ms < 0) return "–";
  // Round to tenths of a second in integer ms to avoid float drift (e.g. 250 -> 0.3, not 0.2).
  const tenths = Math.round(ms / 100);
  return prefix(`${(tenths / 10).toFixed(1)}s`, opts);
}

/** Node badge text: "+1.2s" (a node's added time). */
export function formatBadge(ms: number): string {
  const text = formatMs(ms);
  return text === "–" ? text : `+${text}`;
}

/**
 * US dollars with sensible precision.
 *   0 -> "$0", 0.0016 -> "$0.0016", 0.00163 -> "$0.0016", 0.0004 -> "$0.0004", 0.5 -> "$0.50",
 *   12.345 -> "$12.35", 1234 -> "$1,234.00", Infinity -> "∞", < $0.000001 -> "<$0.000001".
 * As a floor, a zero is a real lower bound and shows cents like any other amount: "≥ $0.00".
 */
export function formatUsd(usd: number, opts?: FormatOptions): string {
  if (usd === Infinity) return prefix(INF, opts);
  if (!Number.isFinite(usd) || usd < 0) return "–";
  let text: string;
  if (usd === 0) {
    text = opts?.floor ? "$0.00" : "$0";
  } else if (usd < 0.000001) {
    text = "<$0.000001";
  } else if (usd < 1) {
    // Two significant digits, never exponent notation in this range.
    const digits = Math.max(2, 1 - Math.floor(Math.log10(usd)));
    // Drop trailing zeros beyond cents: 0.00040 -> 0.0004, 0.050 -> 0.05, but 0.50 stays.
    text = `$${usd.toFixed(Math.min(digits, 6)).replace(/(\.\d\d\d*?)0+$/, "$1")}`;
  } else {
    text = `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return prefix(text, opts);
}
