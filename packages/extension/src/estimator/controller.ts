// Author: Mugdha Vairagade
// Keeps an estimate up to date: reads the workflow from a WorkflowSource, loads the
// override layers for it, and recomputes (debounced) whenever the source changes.
// Also applies the panel's edits through the override store.
import type { EstimateResult, N8nWorkflow } from "@n8n-est/core";
import type { EntryFor, Layers, Metric, OverrideStore, Scope } from "../storage";
import { runEstimate, type RunOptions } from "./run";
import type { Support } from "../adapter";
import type { UnsupportedInfo, WorkflowSource } from "./source";

export const DEBOUNCE_MS = 300;

export interface EstimatorState {
  status: "idle" | "loading" | "ready" | "empty" | "unsupported" | "error";
  result?: EstimateResult;
  workflow?: N8nWorkflow;
  workflowId?: string;
  layers?: Layers;
  /** Set when status is "unsupported": no result is kept, so no numbers can be shown. */
  unsupported?: UnsupportedInfo;
  n8nVersion?: string;
  support?: Support;
  error?: string;
}

/** One edit from the panel. `key` is the node type (time) or price key (cost). */
export interface EditRequest<M extends Metric = Metric> {
  metric: M;
  scope: Scope;
  key: string;
  nodeName: string;
  /** Required for save, ignored for reset. */
  entry?: EntryFor[M];
}

export interface EstimatorDeps {
  source: WorkflowSource;
  store: Pick<OverrideStore, "loadLayers" | "setOverride" | "resetOverride">;
  host: string;
  debounceMs?: number;
  options?: RunOptions;
}

export interface Estimator {
  getState(): EstimatorState;
  subscribe(listener: (s: EstimatorState) => void): () => void;
  /** Subscribe to the source and compute the first estimate (not debounced). */
  start(): Promise<void>;
  stop(): void;
  /** Schedule a recompute; calls within `debounceMs` coalesce into one. */
  refresh(): void;
  /** Reload layers and recompute now. */
  recompute(): Promise<void>;
  /** Store an override, then recompute. Returns what the store clamped. */
  save(edit: EditRequest): Promise<{ clamped: string[] }>;
  /** Remove an override (falls back to the next layer), then recompute. */
  reset(edit: EditRequest): Promise<void>;
}

export function createEstimator(deps: EstimatorDeps): Estimator {
  const debounceMs = deps.debounceMs ?? DEBOUNCE_MS;
  let state: EstimatorState = { status: "idle" };
  const listeners = new Set<(s: EstimatorState) => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  let seq = 0;

  function set(next: EstimatorState): void {
    state = next;
    for (const l of [...listeners]) l(state);
  }

  async function compute(): Promise<void> {
    const my = ++seq;
    if (state.status === "idle") set({ ...state, status: "loading" });
    try {
      const snap = await deps.source.get();
      if (my !== seq) return;
      if (!snap) {
        set({ status: "empty" });
        return;
      }
      if ("unsupported" in snap) {
        // Drop any earlier result: an unreadable workflow must never show old numbers.
        set({ status: "unsupported", unsupported: snap.unsupported, n8nVersion: snap.unsupported.n8nVersion });
        return;
      }
      const layers = await deps.store.loadLayers(deps.host, snap.workflowId);
      if (my !== seq) return;
      const result = runEstimate(snap.workflow, layers, deps.options);
      set({
        status: "ready",
        result,
        workflow: snap.workflow,
        workflowId: snap.workflowId,
        layers,
        ...(snap.n8nVersion !== undefined ? { n8nVersion: snap.n8nVersion } : {}),
        ...(snap.support !== undefined ? { support: snap.support } : {}),
      });
    } catch (e) {
      if (my !== seq) return;
      set({ ...state, status: "error", error: (e as Error).message });
    }
  }

  function refresh(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void compute();
    }, debounceMs);
  }

  function ctxFor(edit: EditRequest) {
    if (edit.scope === "user") return undefined;
    const workflowId = state.workflowId;
    if (!workflowId) throw new Error("this workflow has no id yet: save it in n8n first, or use All of type");
    return edit.scope === "node" ? { workflowId, nodeName: edit.nodeName } : { workflowId };
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async start() {
      unsubscribe ??= deps.source.subscribe(refresh);
      await compute();
    },
    stop() {
      unsubscribe?.();
      unsubscribe = undefined;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      seq++;
    },
    refresh,
    recompute: compute,
    async save(edit) {
      if (!edit.entry) throw new Error("nothing to save");
      const res = await deps.store.setOverride(deps.host, edit.metric, edit.scope, edit.key, edit.entry, ctxFor(edit));
      await compute();
      return res;
    },
    async reset(edit) {
      await deps.store.resetOverride(deps.host, edit.metric, edit.scope, edit.key, ctxFor(edit));
      await compute();
    },
  };
}
