// Author: Mugdha Vairagade
import type { MetricResult } from "@n8n-est/core";
import { convertedMarker, markText, type ConvertedMarker } from "../lib/converted";
import { formatMs, formatUsd } from "../lib/format";

/** A money value; converted values get an asterisk, the amber colour and the conversion tooltip. */
export function Money({ text, marker, class: cls }: { text: string; marker?: ConvertedMarker; class?: string }) {
  const base = cls ? `num ${cls}` : "num";
  return (
    <span class={marker ? `${base} converted` : base} title={marker?.title}>
      {markText(text, marker)}
    </span>
  );
}

export interface PillProps {
  time?: MetricResult;
  cost?: MetricResult;
  open: boolean;
  onToggle: () => void;
}

export function StopwatchIcon() {
  return (
    <svg class="pill-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M12 13V9M9.5 2.5h5M19 6l-1.5 1.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" />
    </svg>
  );
}

export function Pill({ time, cost, open, onToggle }: PillProps) {
  const incomplete =
    [time, cost].some((m) => m && (m.incomplete || m.unknownNodes.length > 0));
  return (
    <button
      type="button"
      class="pill"
      aria-expanded={open}
      aria-label="Run estimate"
      title="Static estimate: a floor, not a prediction"
      onClick={onToggle}
    >
      <StopwatchIcon />
      {/* MetricResult.min is treated as the full total (perRun already included). */}
      {time && <span class="num">{formatMs(time.min, { floor: true })}</span>}
      {time && cost && <span class="pill-divider" aria-hidden="true" />}
      {cost && <Money text={formatUsd(cost.min, { floor: true })} marker={convertedMarker(cost, "total")} />}
      {incomplete && (
        <span class="pill-incomplete" title="Incomplete: some nodes are excluded or unknown">
          !
        </span>
      )}
    </button>
  );
}
