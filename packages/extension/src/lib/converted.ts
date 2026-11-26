// Author: Mugdha Vairagade
// Decides whether a money value went through currency conversion, and how to label it.
// Pure functions: the UI shows a marked value with an asterisk, amber colour and this tooltip.
import type { CurrencyConversion, MetricResult, NodeResult } from "@n8n-est/core";

export interface ConvertedMarker {
  /** Tooltip text, e.g. "Converted from €0.0080 at 1 EUR = 1.0975 USD (rate as of 2026-11-26, ECB)". */
  title: string;
  /** The conversion behind the marker, when known. */
  conversion?: CurrencyConversion;
}

/** Which value of a cost result is shown. */
export type MoneyPart = "total" | "perRun";

const SYMBOLS: Record<string, string> = { EUR: "€", GBP: "£", JPY: "¥", USD: "$" };

/** Original amount with its symbol: 0.008 EUR -> "€0.0080", 12.5 EUR -> "€12.50". */
export function formatOriginal(amount: number, currency: string): string {
  const sym = SYMBOLS[currency];
  let digits = 2;
  if (amount > 0 && amount < 1) digits = Math.min(8, Math.max(4, 1 - Math.floor(Math.log10(amount))));
  const n = amount.toFixed(digits);
  return sym ? `${sym}${n}` : `${n} ${currency}`;
}

/** Short source label from the rate's URL: the ECB, else the host name. */
export function sourceLabel(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
  return host === "ecb.europa.eu" || host.endsWith(".ecb.europa.eu") ? "ECB" : host;
}

/** "Converted from €0.0080 at 1 EUR = 1.0975 USD (rate as of 2026-11-26, ECB)". */
export function conversionTitle(c: CurrencyConversion): string {
  return `Converted from ${formatOriginal(c.amount, c.from)} at 1 ${c.from} = ${c.rate} USD (rate as of ${c.asOf}, ${sourceLabel(c.sourceUrl)})`;
}

const GENERIC = "Includes values converted to USD from another currency";

function perRunMarker(m: MetricResult): ConvertedMarker | undefined {
  const pr = m.perRun;
  if (!pr) return undefined;
  if (pr.converted) return { title: conversionTitle(pr.converted), conversion: pr.converted };
  return pr.flags?.includes("converted-currency") ? { title: GENERIC } : undefined;
}

/** Marker for one node's value, when that node's price was converted. */
export function nodeMarker(n: NodeResult): ConvertedMarker | undefined {
  return !n.excluded && n.flags.includes("converted-currency") ? { title: GENERIC } : undefined;
}

/**
 * Marker for a cost value, or undefined when nothing was converted.
 * - "perRun": the per-run (n8n Cloud) floor itself.
 * - "total": min / max and the pill, which carry the marker when any part was converted
 *   (the per-run floor, or any counted node).
 */
export function convertedMarker(m: MetricResult | undefined, part: MoneyPart): ConvertedMarker | undefined {
  if (!m) return undefined;
  const pr = perRunMarker(m);
  if (part === "perRun") return pr;
  const nodes = Object.values(m.perNode).some((n) => nodeMarker(n) !== undefined);
  if (pr && nodes) return { title: `${pr.title}. ${GENERIC}`, conversion: pr.conversion };
  return pr ?? (nodes ? { title: GENERIC } : undefined);
}

/** Value text with the conversion asterisk: "$0.0088" -> "$0.0088*". */
export function markText(text: string, marker: ConvertedMarker | undefined): string {
  return marker ? `${text}*` : text;
}
