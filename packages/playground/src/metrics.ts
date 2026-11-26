// Author: Mugdha Vairagade
// The ONE place the playground picks its metrics.
//
// PLACEHOLDER until W2-A / W2-B: `@n8n-est/time` and `@n8n-est/cost` do not export their
// metrics yet. When they do, replace this file's body with:
//
//   import { createTimeMetric } from "@n8n-est/time";
//   import { createCostMetric } from "@n8n-est/cost";
//   export const METRICS: Metric[] = [createTimeMetric(), createCostMetric()];
//   export const METRICS_ARE_PLACEHOLDER = false;
//
// and add both packages to playground/package.json dependencies ("workspace:*").
import { isExpression, type Metric, type N8nNode, type NodeEvaluation } from "@n8n-est/core";

export const METRICS_ARE_PLACEHOLDER = true;

/** Placeholder floor for every node that is not a Wait. Not a measurement. */
const PLACEHOLDER_NODE_MS = 100;
const WAIT_TYPE = "n8n-nodes-base.wait";

const UNIT_MS: Record<string, number> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
};

function waitEvaluation(node: N8nNode): NodeEvaluation {
  const p = node.parameters ?? {};
  const resume = typeof p.resume === "string" ? p.resume : "timeInterval";
  if (resume === "webhook" || resume === "form") {
    return { min: 0, max: Infinity, flags: ["human-in-the-loop"], rule: "fromParam", source: "default", key: WAIT_TYPE };
  }
  if (resume !== "timeInterval" || isExpression(p.amount) || isExpression(p.unit)) {
    return { min: PLACEHOLDER_NODE_MS, max: PLACEHOLDER_NODE_MS, flags: ["expression-unresolved"], rule: "fixed", source: "default", key: WAIT_TYPE };
  }
  const amount = typeof p.amount === "number" ? p.amount : Number(p.amount ?? 1);
  // n8n Wait v1 defaulted to hours; later versions default to seconds.
  const unit = typeof p.unit === "string" ? p.unit : (node.typeVersion ?? 1) < 1.1 ? "hours" : "seconds";
  const ms = Number.isFinite(amount) && UNIT_MS[unit] ? amount * UNIT_MS[unit] : PLACEHOLDER_NODE_MS;
  return { min: ms, max: ms, flags: [], rule: "fromParam", source: "default", key: WAIT_TYPE };
}

/** Placeholder time metric: 100 ms per node, Wait reads its amount and unit. */
const placeholderTimeMetric: Metric = {
  id: "time",
  unit: "ms",
  evaluate(node) {
    if (node.type === WAIT_TYPE) return waitEvaluation(node);
    return {
      min: PLACEHOLDER_NODE_MS,
      max: PLACEHOLDER_NODE_MS,
      flags: [],
      rule: "fixed",
      source: "default",
      key: node.type,
      note: "placeholder until W2-A",
    };
  },
};

export const METRICS: Metric[] = [placeholderTimeMetric];
