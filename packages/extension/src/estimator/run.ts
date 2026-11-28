// Author: Mugdha Vairagade
// One estimate: the real time and cost metrics over the layered override tables. Pure.
import { estimate, type EstimateOptions, type EstimateResult, type Metric, type N8nWorkflow } from "@n8n-est/core";
import { createCostMetric, type CostMetricOptions } from "@n8n-est/cost";
import { createTimeMetric } from "@n8n-est/time";
import { detectProvider } from "../adapter";
import type { Layers } from "../storage";

/** The two layered tables a run needs (from `store.loadLayers`). */
export type RunLayers = Pick<Layers, "time" | "cost">;

export interface RunOptions {
  /** Passed to core `estimate` (assumed items, sub-workflow resolution, ...). */
  estimate?: EstimateOptions;
  /** Extra cost metric options (chars per token, cloud floor, fx rates). */
  cost?: Omit<CostMetricOptions, "prices" | "detect">;
}

/** The metrics the extension uses, built over `layers`. */
export function createMetrics(layers: RunLayers, opts: RunOptions = {}): Metric[] {
  return [
    createTimeMetric({ table: layers.time }),
    createCostMetric({ ...opts.cost, prices: layers.cost, detect: detectProvider }),
  ];
}

export function runEstimate(workflow: N8nWorkflow, layers: RunLayers, opts: RunOptions = {}): EstimateResult {
  return estimate(workflow, createMetrics(layers, opts), opts.estimate ?? {});
}
