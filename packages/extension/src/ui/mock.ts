// Author: Mugdha Vairagade
// MOCK estimate reproducing the sample values in `Estimator widget on the canvas@2x.png`.
// Workflow: Webhook -> HTTP Request -> IF -> (AI Agent | Wait 5s) -> Slack.
// Replaced by the real adapter + core estimate in W3.
import type { EstimateResult, NodeResult } from "@n8n-est/core";

function node(
  name: string,
  type: string,
  min: number,
  max: number,
  extra: Partial<NodeResult> = {},
): NodeResult {
  return {
    name,
    type,
    min,
    max,
    flags: [],
    rule: "fixed",
    source: "default",
    key: type,
    runs: { min: 1, max: 1 },
    total: { min, max },
    ...extra,
  };
}

const MIN_PATH = ["Webhook", "HTTP Request", "IF", "AI Agent", "Slack"];
const MAX_PATH = ["Webhook", "HTTP Request", "IF", "Wait (long branch)", "Slack"];

export const MOCK_ESTIMATE: EstimateResult = {
  time: {
    metric: "time",
    unit: "ms",
    min: 1900,
    max: 5700,
    criticalPath: MAX_PATH,
    minPath: MIN_PATH,
    perNode: {
      Webhook: node("Webhook", "n8n-nodes-base.webhook", 0, 0),
      "HTTP Request": node("HTTP Request", "n8n-nodes-base.httpRequest", 300, 300, {
        source: "user",
      }),
      IF: node("IF", "n8n-nodes-base.if", 0, 0),
      "AI Agent": node("AI Agent", "@n8n/n8n-nodes-langchain.agent", 1200, 1200, {
        source: "calibrated",
      }),
      Slack: node("Slack", "n8n-nodes-base.slack", 400, 400),
      "Wait (long branch)": node("Wait (long branch)", "n8n-nodes-base.wait", 5000, 5000, {
        rule: "fromParam",
      }),
    },
    unknownNodes: [],
    incomplete: false,
  },
  cost: {
    metric: "cost",
    unit: "USD",
    min: 0.0016,
    max: 0.0016,
    criticalPath: MAX_PATH,
    minPath: MIN_PATH,
    perNode: {
      Webhook: node("Webhook", "n8n-nodes-base.webhook", 0, 0),
      "HTTP Request": node("HTTP Request", "n8n-nodes-base.httpRequest", 0, 0, {
        source: "user",
      }),
      IF: node("IF", "n8n-nodes-base.if", 0, 0),
      "AI Agent": node("AI Agent", "@n8n/n8n-nodes-langchain.agent", 0.0012, 0.0012, {
        rule: "perToken",
        key: "anthropic:claude",
        flags: ["static-text-only", "approximate"],
        note: "$ / 1M input tokens",
      }),
      Slack: node("Slack", "n8n-nodes-base.slack", 0, 0, { flags: ["plan-based"] }),
      "Wait (long branch)": node("Wait (long branch)", "n8n-nodes-base.wait", 0, 0),
    },
    unknownNodes: [],
    incomplete: false,
    perRun: {
      min: 0.0004,
      max: 0.0004,
      note: "n8n Cloud per-execution floor",
      flags: ["converted-currency"],
      converted: {
        from: "EUR",
        amount: 0.000364,
        rate: 1.0975,
        asOf: "2026-11-26",
        sourceUrl: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
      },
    },
  },
};

/** Rows shown in the panel, in mockup order (IF omitted, as in the mockup). */
export const MOCK_ROW_ORDER = ["Webhook", "HTTP Request", "AI Agent", "Slack", "Wait (long branch)"];
