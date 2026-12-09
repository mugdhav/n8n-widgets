// Author: Mugdha Vairagade
import { useEffect, useState } from "preact/hooks";
import type { EstimateResult } from "@n8n-est/core";
import { STORE_SCOPE, type EditTargetOptions, type Estimator, type EstimatorState, type UnsupportedInfo } from "../estimator";
import { Pill, StopwatchIcon } from "./Pill";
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

/** Shown instead of numbers when the workflow cannot be read (untested n8n version, changed editor). */
export function UnsupportedApp({ info }: { info: UnsupportedInfo }) {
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
          <section class="panel" role="dialog" aria-label="Run estimate">
            <header class="panel-head">
              <h2>Run estimate</h2>
              <button type="button" class="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>
                ✕
              </button>
            </header>
            <div class="notice-body">
              <p class="notice-title">{info.title}</p>
              <p class="notice-detail">{info.detail}</p>
            </div>
          </section>
        </div>
      )}
      <div class="pill-wrap" style={{ left: `${PILL_OFFSET_LEFT_PX}px`, bottom: `${PILL_OFFSET_BOTTOM_PX}px` }}>
        <button
          type="button"
          class="pill pill-unsupported"
          aria-expanded={open}
          aria-label="Run estimate"
          title={info.detail}
          onClick={() => setOpen(!open)}
        >
          <StopwatchIcon />
          <span>{info.title}</span>
        </button>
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

  // The workflow could not be read: a notice, never numbers.
  if (state.status === "unsupported" && state.unsupported) return <UnsupportedApp info={state.unsupported} />;
  // Nothing to show until the first estimate (silent on errors: never disturb the n8n page).
  if (!state.result) return null;
  return (
    <App
      estimate={state.result}
      layers={state.layers}
      editOptions={editOptions}
      {...(state.support === "best-effort" ? { note: `n8n ${state.n8nVersion ?? "2.x"}: best effort, not fully tested` } : {})}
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
