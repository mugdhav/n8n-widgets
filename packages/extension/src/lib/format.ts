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
 * Milliseconds to a short duration.
 *   250 -> "250ms", 1900 -> "1.9s", 65000 -> "1m 5s", 3_720_000 -> "1h 2m", Infinity -> "∞".
 */
export function formatMs(ms: number, opts?: FormatOptions): string {
  if (ms === Infinity) return prefix(INF, opts);
  if (!Number.isFinite(ms) || ms < 0) return "–";
  let text: string;
  if (ms < 1000) {
    text = `${Math.round(ms)}ms`;
  } else if (ms < 60_000) {
    // One decimal, but 59.96s must not render as "60.0s".
    const s = Math.round(ms / 100) / 10;
    text = s < 60 ? `${s.toFixed(1)}s` : "1m 0s";
  } else if (ms < 3_600_000) {
    const totalS = Math.round(ms / 1000);
    const m = Math.floor(totalS / 60);
    const s = totalS % 60;
    text = m < 60 ? `${m}m ${s}s` : "1h 0m";
  } else {
    const totalM = Math.round(ms / 60_000);
    text = `${Math.floor(totalM / 60)}h ${totalM % 60}m`;
  }
  return prefix(text, opts);
}

/**
 * US dollars with sensible precision.
 *   0 -> "$0", 0.0016 -> "$0.0016", 0.00163 -> "$0.0016", 0.0004 -> "$0.0004", 0.5 -> "$0.50",
 *   12.345 -> "$12.35", 1234 -> "$1,234.00", Infinity -> "∞", < $0.000001 -> "<$0.000001".
 */
export function formatUsd(usd: number, opts?: FormatOptions): string {
  if (usd === Infinity) return prefix(INF, opts);
  if (!Number.isFinite(usd) || usd < 0) return "–";
  let text: string;
  if (usd === 0) {
    text = "$0";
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
