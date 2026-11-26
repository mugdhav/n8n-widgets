// Author: Mugdha Vairagade
// The ONE place the playground picks its metrics: the real time and cost metrics,
// the same ones the extension uses. Prices come from the bundled pricing table.
import type { EstimateOptions, Metric } from "@n8n-est/core";
import { createCostMetric } from "@n8n-est/cost";
import { createTimeMetric } from "@n8n-est/time";
import { detectProvider } from "../../extension/src/adapter/providers";

export const METRICS_ARE_PLACEHOLDER = false;

/** Build the metrics for one estimate. `settings.charsPerToken` feeds the token heuristic. */
export function createMetrics(options: EstimateOptions): Metric[] {
  const cpt = options.settings?.charsPerToken;
  return [
    createTimeMetric(),
    createCostMetric({
      detect: detectProvider,
      ...(typeof cpt === "number" && cpt > 0 ? { charsPerToken: cpt } : {}),
    }),
  ];
}
