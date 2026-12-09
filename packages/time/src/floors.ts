// Author: Mugdha Vairagade
// Floor table for the time metric: entry type and the built-in, versioned defaults.
//
// EVERY DEFAULT BELOW IS AN ASSUMPTION, NOT A MEASUREMENT. The numbers are modest
// seed values meant to give a plausible floor until the user overrides them or
// calibration (phase 2) replaces them. See packages/time/README.md.

import type { LayeredTable, Source } from "@n8n-est/core";

export type FloorRule = "fixed" | "perItem" | "fromParam";

export interface FloorEntry {
  /**
   * - `fixed`: one flat floor per node run.
   * - `perItem`: the floor times the item count (`ctx.items`).
   * - `fromParam`: read node parameters. Built-in handlers exist for Wait, Form and
   *   HTTP Request; for other types set `param` (dot path) and `unitMs`.
   */
  rule: FloorRule;
  minMs: number;
  maxMs: number;
  source: Source;
  note?: string;
  /** fromParam only (generic handler): dot path into `node.parameters`, e.g. "options.delay". */
  param?: string;
  /** fromParam only (generic handler): ms per unit of `param`. Default 1. */
  unitMs?: number;
}

/** A flat table keyed by node type, plus "*" for unknown types. */
export type FloorTable = Partial<Record<string, FloorEntry>>;

/** Bump when a default value changes, so stored user overrides can show "default changed". */
export const TIME_TABLE_VERSION = 1;

/** Key of the fallback entry used for node types that have no entry. */
export const UNKNOWN_TYPE_KEY = "*";

const ASSUMED = "assumed, not measured";

function fixed(minMs: number, maxMs: number, note = ASSUMED): FloorEntry {
  return { rule: "fixed", minMs, maxMs, source: "default", note };
}

// Removed in n8n 3.0 (kept: 2.x workflows still contain them): cron, interval, start (triggers),
// function, functionItem, itemLists, htmlExtract. Replaced by Schedule Trigger, Manual Trigger,
// Code, Split Out / Aggregate / Sort / Limit / ..., and the HTML node.
// https://docs.n8n.io/changelog/v30-breaking-changes#removed-nodes
const TRIGGERS = [
  "n8n-nodes-base.manualTrigger",
  "n8n-nodes-base.scheduleTrigger",
  "n8n-nodes-base.cron", // removed in 3.0
  "n8n-nodes-base.interval", // removed in 3.0
  "n8n-nodes-base.start", // removed in 2.0
  "@n8n/n8n-nodes-langchain.mcpTrigger",
  "n8n-nodes-base.webhook",
  "n8n-nodes-base.formTrigger",
  "n8n-nodes-base.executeWorkflowTrigger",
  "n8n-nodes-base.errorTrigger",
  "n8n-nodes-base.gmailTrigger",
  "@n8n/n8n-nodes-langchain.chatTrigger",
];

const LOGIC = [
  "n8n-nodes-base.set",
  "n8n-nodes-base.if",
  "n8n-nodes-base.switch",
  "n8n-nodes-base.filter",
  "n8n-nodes-base.merge",
  "n8n-nodes-base.noOp",
  "n8n-nodes-base.splitInBatches",
  "n8n-nodes-base.splitOut",
  "n8n-nodes-base.limit",
  "n8n-nodes-base.aggregate",
  "n8n-nodes-base.sort",
  "n8n-nodes-base.removeDuplicates",
  "n8n-nodes-base.summarize",
  "n8n-nodes-base.itemLists", // removed in 3.0
  "n8n-nodes-base.htmlExtract", // removed in 3.0
  "n8n-nodes-base.renameKeys",
  "n8n-nodes-base.dateTime",
  "n8n-nodes-base.crypto",
  "n8n-nodes-base.html",
  "n8n-nodes-base.markdown",
  "n8n-nodes-base.xml",
  "n8n-nodes-base.respondToWebhook",
  "n8n-nodes-base.stopAndError",
];

const SAAS = [
  "n8n-nodes-base.gmail",
  "n8n-nodes-base.emailSend",
  "n8n-nodes-base.slack",
  "n8n-nodes-base.googleSheets",
  "n8n-nodes-base.googleDrive",
  "n8n-nodes-base.notion",
  "n8n-nodes-base.airtable",
  "n8n-nodes-base.telegram",
  // Other nodes with a "Send and Wait for Response" operation (see SEND_AND_WAIT_TYPES in metric.ts).
  "n8n-nodes-base.discord",
  "n8n-nodes-base.googleChat",
  "n8n-nodes-base.microsoftTeams",
  "n8n-nodes-base.microsoftOutlook",
  "n8n-nodes-base.whatsApp",
];

const LLM = [
  "@n8n/n8n-nodes-langchain.agent",
  "@n8n/n8n-nodes-langchain.chainLlm",
  "@n8n/n8n-nodes-langchain.chainSummarization",
  "@n8n/n8n-nodes-langchain.chainRetrievalQa",
  "@n8n/n8n-nodes-langchain.openAi",
  "@n8n/n8n-nodes-langchain.anthropic",
  "@n8n/n8n-nodes-langchain.informationExtractor",
  "@n8n/n8n-nodes-langchain.textClassifier",
  "@n8n/n8n-nodes-langchain.sentimentAnalysis",
];

function build(): FloorTable {
  const t: FloorTable = {};
  for (const k of TRIGGERS) t[k] = fixed(0, 0, "trigger: execution starts here; assumed, not measured");
  for (const k of LOGIC) t[k] = fixed(1, 5);
  for (const k of SAAS) t[k] = fixed(300, 10_000, "third-party API call; assumed, not measured");
  for (const k of LLM) t[k] = fixed(500, 60_000, "one LLM call; assumed, not measured");
  t["n8n-nodes-base.code"] = fixed(5, 100, "JS/Python sandbox; assumed, not measured");
  // Function and Function Item were removed in n8n 3.0 (replaced by Code); 2.x workflows still have them.
  t["n8n-nodes-base.function"] = fixed(5, 100, "legacy Function node, removed in n8n 3.0; same floor as Code; assumed, not measured");
  t["n8n-nodes-base.functionItem"] = fixed(5, 100, "legacy Function Item node, removed in n8n 3.0; same floor as Code; assumed, not measured");
  // Chat node: "Send Message" only writes to the chat window. "Send and Wait for Response" waits for a
  // person (human-in-the-loop, handled in metric.ts).
  t["@n8n/n8n-nodes-langchain.chat"] = fixed(1, 50, "Chat node, send message; send and wait waits for a person; assumed, not measured");
  t["n8n-nodes-base.dataTable"] = fixed(5, 500);
  t["n8n-nodes-base.executeWorkflow"] = fixed(5, 50, "own overhead only; the engine adds the child workflow; assumed, not measured");
  t["n8n-nodes-base.httpRequest"] = {
    rule: "fromParam",
    minMs: 300,
    maxMs: 300,
    source: "default",
    note: "min = floor; max = timeout x tries + waitBetweenTries x (tries - 1); assumed, not measured",
  };
  t["n8n-nodes-base.wait"] = {
    rule: "fromParam",
    minMs: 0,
    maxMs: 0,
    source: "default",
    note: "exact duration from resume / amount / unit; form or webhook resume = human-in-the-loop",
  };
  t["n8n-nodes-base.form"] = {
    rule: "fromParam",
    minMs: 1,
    maxMs: 50,
    source: "default",
    note: "completion page uses this floor; any other page waits for a person; assumed, not measured",
  };
  t[UNKNOWN_TYPE_KEY] = fixed(100, 10_000, "unknown node type; assumed, not measured");
  return t;
}

/** Built-in floors (ms), version TIME_TABLE_VERSION. All values are assumptions. */
export const DEFAULT_FLOORS: Readonly<FloorTable> = Object.freeze(build());

/** Wrap a flat table as the `default` layer of a layered table. */
export function toLayered(table: LayeredTable<FloorEntry> | FloorTable): LayeredTable<FloorEntry> {
  const d = (table as { default?: unknown }).default;
  if (d && typeof d === "object" && !("rule" in d)) return table as LayeredTable<FloorEntry>;
  return { default: table as FloorTable };
}
