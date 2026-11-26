// Author: Mugdha Vairagade
import { useState } from "preact/hooks";
import type { EstimateResult } from "@n8n-est/core";
import { Pill } from "./Pill";
import { Panel } from "./Panel";

/**
 * Pill placement. n8n's canvas zoom controls ("Fit", +, -, reset) sit at the bottom-left,
 * so the pill is offset to their right. Unverified guess: tune against the pinned n8n
 * version in DevTools (GATE-1).
 */
export const PILL_OFFSET_LEFT_PX = 240;
export const PILL_OFFSET_BOTTOM_PX = 16;
/** Gap between the top of the pill and the bottom of the panel. */
export const PANEL_GAP_PX = 12;
/** The panel's left edge aligns with the canvas edge rather than the pill. */
export const PANEL_OFFSET_LEFT_PX = 16;
/** Pill height used to stack the panel above it. */
export const PILL_HEIGHT_PX = 40;

export interface AppProps {
  estimate: EstimateResult;
  rowOrder?: string[];
}

export function App({ estimate, rowOrder }: AppProps) {
  const [open, setOpen] = useState(false);
  return (
    <div class="est-root">
      {open && (
        <div
          class="panel-wrap"
          style={{
            left: `${PANEL_OFFSET_LEFT_PX}px`,
            bottom: `${PILL_OFFSET_BOTTOM_PX + PILL_HEIGHT_PX + PANEL_GAP_PX}px`,
          }}
        >
          <Panel estimate={estimate} rowOrder={rowOrder} onClose={() => setOpen(false)} />
        </div>
      )}
      <div
        class="pill-wrap"
        style={{ left: `${PILL_OFFSET_LEFT_PX}px`, bottom: `${PILL_OFFSET_BOTTOM_PX}px` }}
      >
        <Pill time={estimate.time} cost={estimate.cost} open={open} onToggle={() => setOpen(!open)} />
      </div>
    </div>
  );
}
