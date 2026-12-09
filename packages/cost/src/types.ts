// Author: Mugdha Vairagade
// Types for the cost metric. Provider detection is injected (it lives in the extension adapter).
import type { Flag, LayeredTable, N8nNode } from "@n8n-est/core";
import type { FxRates, PriceEntry, PricingTable } from "@n8n-est/pricing";

export type ProviderKind = "llm" | "http" | "email" | "builtin" | "mcp" | "unknown";

/**
 * What provider detection found for one node. Built only from the node type, its parameters
 * and its sub-nodes. It must never carry a credential id, name or secret.
 */
export interface DetectResult {
  /** Pricing key, e.g. `openai:gpt-4o-mini`, `host:ipqualityscore.com`, `n8n:set`. */
  priceKey?: string;
  /** Pricing keys to try, most specific first (e.g. `host:www.x.com`, then `host:x.com`). */
  candidates?: string[];
  kind: ProviderKind;
  /** e.g. "openai", "anthropic", "gmail", "smtp", "n8n". */
  provider?: string;
  /** Model id as written in the node (static value only). */
  model?: string;
  /** Hostname for HTTP Request / MCP nodes. */
  host?: string;
  /** True when the node had no model parameter and `model` is n8n's default for it ("default model assumed"). */
  defaultModel?: boolean;
  /** Flags found during detection, e.g. `expression-unresolved`. */
  flags: Flag[];
}

export interface DetectOptions {
  /** True if the active pricing table has an entry for `key`. */
  hasPrice?: (key: string) => boolean;
}

/**
 * Injected provider detection. `attachments` are the node's ai_* sub-nodes
 * (an AI Agent or chain takes its model from its `ai_languageModel` sub-node).
 * The extension adapter's `detectProvider` conforms to this type.
 */
export type DetectProvider = (node: N8nNode, attachments: N8nNode[], opts?: DetectOptions) => DetectResult;

/** n8n Cloud per-execution floor: plan price ÷ included executions, in the plan's currency. */
export interface CloudFloor {
  amount: number;
  currency: string;
  note?: string;
}

export interface CostMetricOptions {
  /** A pricing table, or a layered table of price entries. Default: the bundled pricing table. */
  prices?: PricingTable | LayeredTable<PriceEntry>;
  detect: DetectProvider;
  /** Characters per token for the static-text heuristic. Default 4. */
  charsPerToken?: number;
  /** Output tokens assumed for the max when the model node sets no limit. Default 4096. */
  defaultMaxOutputTokens?: number;
  /** Added once per run (the n8n Cloud execution floor). Absent: no per-run cost. */
  cloudFloor?: CloudFloor;
  /**
   * Exchange rates (`<FROM>/USD`) used to convert a non-USD floor to USD.
   * Default: `prices.fxRates` when `prices` is a pricing table, else the bundled table's.
   */
  fxRates?: FxRates;
}
