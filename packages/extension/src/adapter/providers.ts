// Author: Mugdha Vairagade
/**
 * Provider detection: map an n8n node to a pricing key.
 *
 * Inputs used: node `type`, `typeVersion`, `parameters`, and the credential TYPE keys
 * (e.g. `openAiApi`). Credential ids, names and any other credential field are never read
 * into the result, and no secret is ever touched. The returned object only carries values
 * derived from the type, the model id and the URL host.
 *
 * Node type names and parameter shapes were checked against the n8n docs and real exported
 * workflows (n8n docs knowledge search, 2026-11-26):
 * - OpenAI Chat Model `@n8n/n8n-nodes-langchain.lmChatOpenAi`, `parameters.model` is a
 *   resource locator `{ __rl: true, mode: "list", value: "gpt-4o-mini" }` (typeVersion 1.2).
 *   https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.lmchatopenai
 *   and exported workflows in https://community.n8n.io/t/205469, https://community.n8n.io/t/100970
 * - OpenAI node `@n8n/n8n-nodes-langchain.openAi`, `parameters.modelId` is a resource locator
 *   (`mode: "list"` or `"id"`) or, in older versions, a plain string (typeVersion 1.6-1.8).
 *   https://community.n8n.io/t/166155, https://community.n8n.io/t/182348
 * - Anthropic Chat Model `@n8n/n8n-nodes-langchain.lmChatAnthropic`, `parameters.model`
 *   (plain string in early versions, resource locator in later ones).
 *   https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.lmchatanthropic
 * - Anthropic node `@n8n/n8n-nodes-langchain.anthropic` (Text > Message a Model, Document,
 *   Image, File, Prompt). Read `modelId` like the OpenAI node; `model` as a fallback.
 *   https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-langchain.anthropic
 * - AI Agent `@n8n/n8n-nodes-langchain.agent` and Basic LLM Chain `.chainLlm` get their model
 *   from a sub-node on the `ai_languageModel` connection.
 *   https://docs.n8n.io/build/integrate-ai/langchain-in-n8n
 * - MCP Client Tool `@n8n/n8n-nodes-langchain.mcpClientTool`: `parameters.sseEndpoint` in
 *   typeVersion 1, `parameters.endpointUrl` from 1.1+. MCP Client (step node)
 *   `@n8n/n8n-nodes-langchain.mcpClient` uses `endpointUrl`.
 *   https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp
 *   https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcpclient
 *   https://community.n8n.io/t/116430 (sseEndpoint), https://community.n8n.io/t/209225 (endpointUrl)
 * - Gmail `n8n-nodes-base.gmail`: resource `message` ops send / reply / sendAndWait, resource
 *   `thread` op reply. n8n omits default-valued params from the JSON, and the defaults are
 *   resource `message`, operation `send` (see the "Notify Rejection" node in
 *   https://community.n8n.io/t/153125).
 *   https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.gmail#operations
 * - Send Email `n8n-nodes-base.emailSend`: ops send, sendAndWait (both send an SMTP mail).
 *   https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.sendemail
 */
import type { Flag, N8nNode } from "@n8n-est/core";

export type ProviderKind = "llm" | "http" | "email" | "builtin" | "mcp" | "unknown";

export interface ProviderMatch {
  /** Pricing key, e.g. `openai:gpt-4o-mini`, `host:ipqualityscore.com`, `n8n:set`. */
  priceKey?: string;
  /**
   * Pricing keys to try, most specific first (`priceKey` is the first one picked).
   * Set for HTTP hosts: `host:www.x.com`, then `host:x.com`.
   */
  candidates?: string[];
  kind: ProviderKind;
  /** e.g. "openai", "anthropic", "gmail", "smtp", "n8n". */
  provider?: string;
  /** Raw model id as written in the node (static value only). */
  model?: string;
  /** Hostname for HTTP Request / MCP nodes. */
  host?: string;
  flags: Flag[];
}

export interface DetectOptions {
  /**
   * Optional lookup into the pricing table. When given, `priceKey` is the first candidate
   * that has a price; otherwise it is the most specific candidate.
   */
  hasPrice?: (key: string) => boolean;
}

const LC = "@n8n/n8n-nodes-langchain.";
const BASE = "n8n-nodes-base.";

/* ---------- LLM ---------- */

interface LlmSpec {
  provider: string;
  /** Parameter names that hold the model, tried in order. */
  modelParams: string[];
  normalise: (id: string) => string | undefined;
}

const LLM_NODES: Record<string, LlmSpec> = {
  [`${LC}lmChatOpenAi`]: { provider: "openai", modelParams: ["model"], normalise: normaliseOpenAi },
  [`${LC}openAi`]: { provider: "openai", modelParams: ["modelId", "model"], normalise: normaliseOpenAi },
  [`${LC}lmChatAnthropic`]: { provider: "anthropic", modelParams: ["model"], normalise: normaliseAnthropic },
  [`${LC}anthropic`]: { provider: "anthropic", modelParams: ["modelId", "model"], normalise: normaliseAnthropic },
};

/** Root nodes that take their model from an attached `ai_languageModel` sub-node. */
const LLM_ROOTS = new Set(
  [
    "agent",
    "agentTool",
    "chainLlm",
    "chainRetrievalQa",
    "chainSummarization",
    "informationExtractor",
    "sentimentAnalysis",
    "textClassifier",
  ].map((s) => LC + s),
);

/** `gpt-4o-2024-08-06` → `gpt-4o`. Fine-tuned (`ft:`) models are priced differently: no key. */
export function normaliseOpenAi(id: string): string | undefined {
  const m = id.trim().toLowerCase().replace(/^models\//, "");
  if (!m || m.startsWith("ft:")) return undefined;
  return m.replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

/** `claude-sonnet-4-5-20250929` → `claude-sonnet-4-5`; `claude-sonnet-4.5` → `claude-sonnet-4-5`. */
export function normaliseAnthropic(id: string): string | undefined {
  const m = id.trim().toLowerCase();
  if (!m) return undefined;
  return m
    .replace(/-\d{8}$/, "")
    .replace(/-latest$/, "")
    .replace(/(\d)\.(\d)/g, "$1-$2");
}

type ParamValue = { kind: "static"; value: string } | { kind: "expression" } | { kind: "missing" };

/** True for an n8n expression: a `=`-prefixed string containing `{{`. */
function isExpression(s: string): boolean {
  return s.startsWith("=") && s.includes("{{");
}

/** Read a string param that may be a plain string, `=`-prefixed, or a resource locator. */
function readStringParam(raw: unknown): ParamValue {
  let v: unknown = raw;
  if (v && typeof v === "object" && (v as { __rl?: unknown }).__rl === true) {
    v = (v as { value?: unknown }).value;
  }
  if (typeof v !== "string") return { kind: "missing" };
  if (isExpression(v)) return { kind: "expression" };
  const s = v.startsWith("=") ? v.slice(1) : v;
  return s.trim() ? { kind: "static", value: s.trim() } : { kind: "missing" };
}

function detectLlm(node: N8nNode, spec: LlmSpec): ProviderMatch {
  const params = node.parameters ?? {};
  let pv: ParamValue = { kind: "missing" };
  for (const p of spec.modelParams) {
    pv = readStringParam(params[p]);
    if (pv.kind !== "missing") break;
  }
  const base = { kind: "llm" as const, provider: spec.provider };
  if (pv.kind === "expression") return { ...base, flags: ["expression-unresolved"] };
  if (pv.kind === "missing") return { ...base, flags: ["unknown-price"] };

  // OpenAI-compatible endpoint (OpenRouter, DeepSeek, ...) via a custom base URL:
  // the OpenAI price list does not apply.
  const options = params.options;
  if (spec.provider === "openai" && options && typeof options === "object") {
    const baseUrl = readStringParam((options as Record<string, unknown>).baseURL);
    if (baseUrl.kind === "static") {
      const host = parseHost(baseUrl.value);
      if (host && host !== "api.openai.com") {
        return { ...base, model: pv.value, host, flags: ["unknown-price"] };
      }
    } else if (baseUrl.kind === "expression") {
      return { ...base, model: pv.value, flags: ["expression-unresolved", "unknown-price"] };
    }
  }

  const norm = spec.normalise(pv.value);
  if (!norm) return { ...base, model: pv.value, flags: ["unknown-price"] };
  return { ...base, model: pv.value, priceKey: `${spec.provider}:${norm}`, flags: [] };
}

/** A language-model sub-node we do not price (OpenRouter, Ollama, Gemini, ...). */
function detectOtherLlm(node: N8nNode): ProviderMatch | undefined {
  if (!node.type.startsWith(`${LC}lm`)) return undefined;
  const provider = node.type.slice(LC.length).replace(/^lm(Chat)?/, "").toLowerCase() || undefined;
  const pv = readStringParam(node.parameters?.model);
  return {
    kind: "llm",
    provider,
    ...(pv.kind === "static" ? { model: pv.value } : {}),
    flags: pv.kind === "expression" ? ["expression-unresolved", "unknown-price"] : ["unknown-price"],
  };
}

function detectLanguageModel(node: N8nNode): ProviderMatch | undefined {
  const spec = LLM_NODES[node.type];
  if (spec) return detectLlm(node, spec);
  return detectOtherLlm(node);
}

/* ---------- HTTP / MCP host parsing ---------- */

/** Hostname from a static URL; undefined if unparsable. Adds `https://` if no scheme. */
export function parseHost(url: string): string | undefined {
  const s = url.trim();
  if (!s) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const h = new URL(withScheme).hostname.toLowerCase();
    return h || undefined;
  } catch {
    return undefined;
  }
}

type HostValue = { kind: "static"; host: string } | { kind: "expression" } | { kind: "missing" };

/**
 * Host from a URL parameter. A `=`-prefixed value without `{{` is static. An expression URL
 * is resolved only when the scheme + host part is literal text, e.g.
 * `=https://api.x.com/v1/{{ $json.id }}` → `api.x.com`.
 */
function readHostParam(raw: unknown): HostValue {
  let v: unknown = raw;
  if (v && typeof v === "object" && (v as { __rl?: unknown }).__rl === true) {
    v = (v as { value?: unknown }).value;
  }
  if (typeof v !== "string") return { kind: "missing" };
  const s = v.startsWith("=") ? v.slice(1) : v;
  if (!s.trim()) return { kind: "missing" };
  if (v.startsWith("=") && s.includes("{{")) {
    const m = /^\s*([a-z][a-z0-9+.-]*:\/\/[^/?#{}\s]+)(?=[/?#]|$)/i.exec(s);
    const host = m?.[1] ? parseHost(m[1]) : undefined;
    return host ? { kind: "static", host } : { kind: "expression" };
  }
  const host = parseHost(s);
  return host ? { kind: "static", host } : { kind: "missing" };
}

/** `www.a.b.com` → [`www.a.b.com`, `a.b.com`, `b.com`]. IPs and single labels: just the host. */
export function hostCandidates(host: string): string[] {
  if (/^[\d.]+$/.test(host) || host.includes(":") || !host.includes(".")) return [host];
  const labels = host.split(".");
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}

function pick(candidates: string[], opts: DetectOptions | undefined): string | undefined {
  if (opts?.hasPrice) return candidates.find((k) => opts.hasPrice?.(k)) ?? candidates[0];
  return candidates[0];
}

const HTTP_NODES = new Set([`${BASE}httpRequest`, `${BASE}httpRequestTool`, `${LC}toolHttpRequest`]);

function detectHttp(node: N8nNode, opts: DetectOptions | undefined): ProviderMatch {
  const hv = readHostParam(node.parameters?.url);
  if (hv.kind !== "static") {
    return {
      kind: "http",
      flags: hv.kind === "expression" ? ["unknown-host", "expression-unresolved"] : ["unknown-host"],
    };
  }
  const candidates = hostCandidates(hv.host).map((h) => `host:${h}`);
  return { kind: "http", host: hv.host, priceKey: pick(candidates, opts), candidates, flags: [] };
}

const MCP_NODES = new Set([`${LC}mcpClientTool`, `${LC}mcpClient`]);

function detectMcp(node: N8nNode): ProviderMatch {
  const params = node.parameters ?? {};
  let hv = readHostParam(params.endpointUrl);
  if (hv.kind === "missing") hv = readHostParam(params.sseEndpoint);
  if (hv.kind !== "static") {
    return {
      kind: "mcp",
      provider: "mcp",
      flags: hv.kind === "expression" ? ["unknown-host", "expression-unresolved"] : ["unknown-host"],
    };
  }
  return { kind: "mcp", provider: "mcp", host: hv.host, priceKey: `mcp:${hv.host}`, flags: [] };
}

/* ---------- Email ---------- */

const GMAIL_NODES = new Set([`${BASE}gmail`, `${BASE}gmailTool`]);
const SMTP_NODES = new Set([`${BASE}emailSend`, `${BASE}emailSendTool`]);

function staticParam(node: N8nNode, name: string, fallback: string): string | undefined {
  const pv = readStringParam(node.parameters?.[name]);
  if (pv.kind === "missing") return fallback;
  return pv.kind === "static" ? pv.value : undefined;
}

function detectGmail(node: N8nNode): ProviderMatch {
  const resource = staticParam(node, "resource", "message");
  const operation = staticParam(node, "operation", "send");
  if (resource === undefined || operation === undefined) {
    return { kind: "email", provider: "gmail", flags: ["expression-unresolved"] };
  }
  const sends =
    (resource === "message" && ["send", "reply", "sendAndWait"].includes(operation)) ||
    (resource === "thread" && operation === "reply");
  // Non-send operations (labels, get, drafts) are plain API calls with no per-mail price.
  return sends
    ? { kind: "email", provider: "gmail", priceKey: "gmail:send", flags: [] }
    : { kind: "email", provider: "gmail", flags: [] };
}

function detectSmtp(): ProviderMatch {
  // Both operations (send, sendAndWait) send one SMTP mail.
  return { kind: "email", provider: "smtp", priceKey: "smtp:send", flags: [] };
}

/* ---------- Built-ins ---------- */

/**
 * `n8n-nodes-base.<short>` → `n8n:<short>`. Keys match `packages/pricing/src/seed.json`.
 * Core / utility nodes that make no external call. Checked against the n8n docs
 * (n8n docs knowledge search, 2026-11-27):
 * - Core node list: https://docs.n8n.io/integrations/builtin/core-nodes and
 *   https://docs.n8n.io/build/flow-logic (If, Switch, Merge, Compare Datasets, Code, Loop Over
 *   Items `splitInBatches`, Wait, Execute Workflow, Stop And Error).
 * - Data transformation: Aggregate, Limit, Remove Duplicates, Sort, Split Out, Summarize
 *   (replace the hidden legacy Item Lists node).
 *   https://docs.n8n.io/build/work-with-data/expressions-versus-data-nodes
 *   https://docs.n8n.io/changelog/v30-breaking-changes#removed-nodes (also Function / Function
 *   Item → Code, HTML Extract → HTML, Convert to File, Extract from File, Read/Write Files)
 * - Date & Time, Crypto, HTML, XML, Markdown, Rename Keys, Execution Data, No Operation,
 *   Debug Helper, JWT, TOTP, Execute Command, Compression: pages under
 *   https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.<name>
 */
export const BUILTIN_SHORT_NAMES = [
  "form",
  "dataTable",
  "set",
  "if",
  "merge",
  "wait",
  "respondToWebhook",
  "switch",
  "code",
  "noOp",
  "stickyNote",
  "executeWorkflow",
  "splitInBatches",
  "limit",
  "aggregate",
  "filter",
  "sort",
  "removeDuplicates",
  "splitOut",
  "summarize",
  "dateTime",
  "crypto",
  "html",
  "xml",
  "markdown",
  "compareDatasets",
  "renameKeys",
  "itemLists",
  "stopAndError",
  "executionData",
  "convertToFile",
  "extractFromFile",
  "compression",
  "readWriteFile",
  "debugHelper",
  "jwt",
  "totp",
  "executeCommand",
  "function",
  "functionItem",
  "htmlExtract",
] as const;

const BUILTINS = new Set<string>(BUILTIN_SHORT_NAMES.map((s) => BASE + s));

/**
 * Trigger types that do not end in `Trigger`: Webhook, and the legacy Start / Cron / Interval
 * (replaced by Manual Trigger and Schedule Trigger, see
 * https://docs.n8n.io/changelog/v30-breaking-changes#removed-nodes).
 */
const EXTRA_TRIGGERS = new Set(["webhook", "start", "cron", "interval"].map((s) => BASE + s));

/**
 * Any trigger: a type whose name ends in `Trigger` (case-insensitive, any package, e.g.
 * `manualTrigger`, `scheduleTrigger`, `gmailTrigger`, `@n8n/n8n-nodes-langchain.chatTrigger`),
 * or one of `EXTRA_TRIGGERS`. Triggers, polling app triggers included, have no per-call price:
 * n8n bills per workflow execution. https://docs.n8n.io/connect/create-nodes/plan-your-node/choose-a-node-type
 */
export function isTriggerType(type: string): boolean {
  return /trigger$/i.test(type) || EXTRA_TRIGGERS.has(type);
}

/* ---------- Entry point ---------- */

/**
 * Detect the provider and pricing key of one node.
 *
 * @param attachments sub-nodes attached to `node` (from `WorkflowGraph.attachments`); an AI
 *   Agent / chain takes its model from the first language-model sub-node in the list
 *   (tools, memory and parsers are skipped).
 */
export function detectProvider(
  node: N8nNode,
  attachments: N8nNode[] = [],
  opts?: DetectOptions,
): ProviderMatch {
  const type = node.type;

  const llm = detectLanguageModel(node);
  if (llm) return llm;

  if (LLM_ROOTS.has(type)) {
    for (const sub of attachments) {
      const m = detectLanguageModel(sub);
      if (m) return m;
    }
    return { kind: "llm", flags: ["unknown-price"] };
  }

  if (HTTP_NODES.has(type)) return detectHttp(node, opts);
  if (MCP_NODES.has(type)) return detectMcp(node);
  if (GMAIL_NODES.has(type)) return detectGmail(node);
  if (SMTP_NODES.has(type)) return detectSmtp();

  if (isTriggerType(type)) {
    return { kind: "builtin", provider: "n8n", priceKey: "n8n:trigger", flags: [] };
  }

  if (BUILTINS.has(type)) {
    return { kind: "builtin", provider: "n8n", priceKey: `n8n:${type.slice(BASE.length)}`, flags: [] };
  }

  return { kind: "unknown", flags: ["unknown-type"] };
}
