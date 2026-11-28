// Author: Mugdha Vairagade
import { useEffect, useState } from "preact/hooks";
import type { EstimateResult } from "@n8n-est/core";
import { STORE_SCOPE, type EditTargetOptions, type Estimator, type EstimatorState } from "../estimator";
import { Pill } from "./Pill";
import { Panel, type PanelProps } from "./Panel";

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

export type AppProps = { estimate: EstimateResult } & Omit<PanelProps, "estimate" | "onClose">;

/** Pill plus panel for one estimate. */
export function App({ estimate, ...panel }: AppProps) {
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
          <Panel estimate={estimate} {...panel} onClose={() => setOpen(false)} />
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

export interface LiveAppProps {
  estimator: Estimator;
  editOptions?: EditTargetOptions;
  /** Initial "Show node badges" value. */
  badges?: boolean;
  onBadgesChange?: (on: boolean) => void;
}

/** App bound to an estimator: renders its latest result and routes edits to the store. */
export function LiveApp({ estimator, editOptions, badges: initialBadges = true, onBadgesChange }: LiveAppProps) {
  const [state, setState] = useState<EstimatorState>(estimator.getState());
  const [badges, setBadges] = useState(initialBadges);
  useEffect(() => {
    setState(estimator.getState());
    return estimator.subscribe(setState);
  }, [estimator]);

  // Nothing to show until the first estimate (silent on errors: never disturb the n8n page).
  if (!state.result) return null;
  return (
    <App
      estimate={state.result}
      layers={state.layers}
      editOptions={editOptions}
      badges={badges}
      onBadgesChange={(on) => {
        setBadges(on);
        onBadgesChange?.(on);
      }}
      onSave={(t, scope, entry) =>
        estimator.save({ metric: t.metric, scope: STORE_SCOPE[scope], key: t.key, nodeName: t.nodeName, entry })
      }
      onReset={(t, scope) =>
        estimator.reset({ metric: t.metric, scope: STORE_SCOPE[scope], key: t.key, nodeName: t.nodeName })
      }
    />
  );
}
