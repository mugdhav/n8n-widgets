// Author: Mugdha Vairagade
// Test-only provider detection for the node types used in fixtures/. The real detection
// lives in the extension adapter (packages/extension/src/adapter/providers.ts).
// Keys match fixtures/test-prices.json (built-ins and email nodes are keyed by node type).
import type { N8nNode } from "@n8n-est/core";
import type { DetectProvider, DetectResult } from "../src/index.js";

const LC = "@n8n/n8n-nodes-langchain.";

const BUILTINS = new Set(
  [
    "manualTrigger",
    "formTrigger",
    "webhook",
    "executeWorkflowTrigger",
    "set",
    "code",
    "if",
    "switch",
    "merge",
    "noOp",
    "splitInBatches",
    "limit",
    "aggregate",
    "respondToWebhook",
    "dataTable",
    "wait",
    "form",
    "executeWorkflow",
    "stickyNote",
  ].map((s) => `n8n-nodes-base.${s}`),
);
const EMAIL = new Set(["n8n-nodes-base.gmail", "n8n-nodes-base.gmailTrigger", "n8n-nodes-base.emailSend"]);

function str(v: unknown): string | undefined {
  if (v && typeof v === "object" && "value" in v) v = (v as { value: unknown }).value;
  return typeof v === "string" ? v : undefined;
}

/** Host of a URL whose scheme + host part is literal text. */
function host(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  const m = /^=?\s*[a-z]+:\/\/([^/?#{}\s:]+)/i.exec(s);
  return m?.[1]?.toLowerCase();
}

/** n8n 3.x default of the OpenAI Chat Model when `model` is absent (mirrors the adapter; see providers.ts). */
const OPENAI_DEFAULT_MODEL = "gpt-6.1-terra";

function model(node: N8nNode): DetectResult | undefined {
  const provider =
    node.type === `${LC}lmChatOpenAi` ? "openai" : node.type === `${LC}lmChatAnthropic` ? "anthropic" : undefined;
  if (!provider) return undefined;
  const m = str(node.parameters?.model);
  if (!m && provider === "openai" && node.parameters?.model == null) {
    return { kind: "llm", provider, model: OPENAI_DEFAULT_MODEL, priceKey: `openai:${OPENAI_DEFAULT_MODEL}`, defaultModel: true, flags: [] };
  }
  return { kind: "llm", provider, model: m, priceKey: m ? `${provider}:${m}` : undefined, flags: [] };
}

export const detectStub: DetectProvider = (node, attachments) => {
  const t = node.type;
  const direct = model(node);
  if (direct) return direct;
  if (t === `${LC}chainLlm` || t === `${LC}agent` || t === `${LC}agentTool`) {
    for (const a of attachments) {
      const m = model(a);
      if (m) return m;
    }
    return { kind: "llm", flags: [] };
  }
  if (t === "n8n-nodes-base.httpRequest") {
    const h = host(node.parameters?.url);
    return h ? { kind: "http", host: h, priceKey: `host:${h}`, flags: [] } : { kind: "http", flags: [] };
  }
  if (t === `${LC}mcpClientTool`) {
    const h = host(node.parameters?.endpointUrl);
    return { kind: "mcp", provider: "mcp", host: h, priceKey: h ? `mcp:${h}` : undefined, flags: [] };
  }
  if (EMAIL.has(t)) return { kind: "email", priceKey: t, flags: [] };
  if (BUILTINS.has(t)) return { kind: "builtin", provider: "n8n", priceKey: t, flags: [] };
  return { kind: "unknown", flags: ["unknown-type"] };
};
