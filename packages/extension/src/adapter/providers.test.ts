// Author: Mugdha Vairagade
import { readFileSync } from "node:fs";
import type { N8nNode } from "@n8n-est/core";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_SHORT_NAMES,
  detectProvider,
  hostCandidates,
  isTriggerType,
  normaliseAnthropic,
  normaliseOpenAi,
  parseHost,
} from "./index";

const LC = "@n8n/n8n-nodes-langchain.";
const BASE = "n8n-nodes-base.";

function node(type: string, parameters: Record<string, unknown> = {}, extra: Partial<N8nNode> = {}): N8nNode {
  return { name: "N", type, typeVersion: 1, parameters, ...extra };
}
const rl = (value: string, mode = "list") => ({ __rl: true, value, mode });

describe("model normalisation", () => {
  it.each([
    ["gpt-4o-2024-08-06", "gpt-4o"],
    ["gpt-4o-mini", "gpt-4o-mini"],
    ["GPT-4.1-mini", "gpt-4.1-mini"],
    ["models/gpt-5", "gpt-5"],
  ])("openai %s -> %s", (id, want) => expect(normaliseOpenAi(id)).toBe(want));

  it("openai fine-tuned models have no key", () => {
    expect(normaliseOpenAi("ft:gpt-4o-mini:acme::abc")).toBeUndefined();
  });

  it.each([
    ["claude-sonnet-4-5-20250929", "claude-sonnet-4-5"],
    ["claude-sonnet-5-5", "claude-sonnet-5-5"],
    ["claude-haiku-4-5-latest", "claude-haiku-4-5"],
    ["claude-opus-4.5", "claude-opus-4-5"],
    ["claude-3-5-sonnet-20241022", "claude-3-5-sonnet"],
  ])("anthropic %s -> %s", (id, want) => expect(normaliseAnthropic(id)).toBe(want));
});

describe("LLM nodes", () => {
  it("OpenAI Chat Model, resource locator model", () => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, { model: rl("gpt-4o-mini") }, { typeVersion: 1.2 }));
    expect(m).toEqual({ kind: "llm", provider: "openai", model: "gpt-4o-mini", priceKey: "openai:gpt-4o-mini", flags: [] });
  });

  it("OpenAI Chat Model, plain string model, dated id", () => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, { model: "gpt-4o-2024-08-06" }));
    expect(m.priceKey).toBe("openai:gpt-4o");
    expect(m.model).toBe("gpt-4o-2024-08-06");
  });

  it("OpenAI node reads modelId (resource locator, id mode)", () => {
    const m = detectProvider(node(`${LC}openAi`, { modelId: rl("gpt-4o", "id") }, { typeVersion: 1.8 }));
    expect(m.priceKey).toBe("openai:gpt-4o");
  });

  it("OpenAI node reads modelId (plain string)", () => {
    expect(detectProvider(node(`${LC}openAi`, { modelId: "gpt-4o" })).priceKey).toBe("openai:gpt-4o");
  });

  it("Anthropic Chat Model with dated id", () => {
    const m = detectProvider(node(`${LC}lmChatAnthropic`, { model: rl("claude-sonnet-4-5-20250929") }));
    expect(m).toMatchObject({ kind: "llm", provider: "anthropic", priceKey: "anthropic:claude-sonnet-4-5", flags: [] });
  });

  it("Anthropic Chat Model with plain string", () => {
    const m = detectProvider(node(`${LC}lmChatAnthropic`, { model: "claude-sonnet-5-5" }));
    expect(m.priceKey).toBe("anthropic:claude-sonnet-5-5");
  });

  it("Anthropic node reads modelId", () => {
    const m = detectProvider(node(`${LC}anthropic`, { resource: "text", modelId: rl("claude-haiku-4-5-20251001") }));
    expect(m.priceKey).toBe("anthropic:claude-haiku-4-5");
  });

  it("=-prefixed static model is static", () => {
    expect(detectProvider(node(`${LC}lmChatOpenAi`, { model: rl("=gpt-4o-mini") })).priceKey).toBe("openai:gpt-4o-mini");
  });

  it.each([
    { model: "={{ $json.model }}" },
    { model: rl("={{ $json.model }}") },
  ])("expression model -> expression-unresolved, no key (%#)", (params) => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, params));
    expect(m.priceKey).toBeUndefined();
    expect(m.flags).toEqual(["expression-unresolved"]);
    expect(m.provider).toBe("openai");
  });

  it("missing model -> unknown-price", () => {
    const m = detectProvider(node(`${LC}lmChatAnthropic`, {}));
    expect(m).toEqual({ kind: "llm", provider: "anthropic", flags: ["unknown-price"] });
  });

  it("OpenAI model with a custom base URL is not priced as OpenAI", () => {
    const m = detectProvider(
      node(`${LC}lmChatOpenAi`, { model: rl("deepseek-chat"), options: { baseURL: "https://api.deepseek.com/v1" } }),
    );
    expect(m.priceKey).toBeUndefined();
    expect(m.host).toBe("api.deepseek.com");
    expect(m.flags).toContain("unknown-price");
  });

  it("explicit api.openai.com base URL is still OpenAI", () => {
    const m = detectProvider(
      node(`${LC}lmChatOpenAi`, { model: rl("gpt-4o"), options: { baseURL: "https://api.openai.com/v1" } }),
    );
    expect(m.priceKey).toBe("openai:gpt-4o");
  });

  it("other chat model sub-node -> llm, unknown-price", () => {
    const m = detectProvider(node(`${LC}lmChatOpenRouter`, { model: "anthropic/claude-3.5-sonnet" }));
    expect(m).toEqual({ kind: "llm", provider: "openrouter", model: "anthropic/claude-3.5-sonnet", flags: ["unknown-price"] });
  });
});

describe("AI Agent / chain", () => {
  const model = node(`${LC}lmChatOpenAi`, { model: rl("gpt-4o-mini") }, { name: "OpenAI Chat Model" });
  const memory = node(`${LC}memoryBufferWindow`, {}, { name: "Simple Memory" });
  const tool = node(`${LC}mcpClientTool`, { endpointUrl: "https://mcp.example.com/mcp" }, { name: "MCP" });

  it("agent takes the provider from the ai_languageModel sub-node", () => {
    const m = detectProvider(node(`${LC}agent`, { promptType: "define" }), [memory, tool, model]);
    expect(m).toMatchObject({ kind: "llm", provider: "openai", priceKey: "openai:gpt-4o-mini" });
  });

  it("chainLlm with an Anthropic sub-node", () => {
    const m = detectProvider(node(`${LC}chainLlm`), [node(`${LC}lmChatAnthropic`, { model: "claude-opus-4-5-20251101" })]);
    expect(m.priceKey).toBe("anthropic:claude-opus-4-5");
  });

  it("agent without a model sub-node -> llm, unknown-price", () => {
    expect(detectProvider(node(`${LC}agent`), [memory])).toEqual({ kind: "llm", flags: ["unknown-price"] });
    expect(detectProvider(node(`${LC}agent`))).toEqual({ kind: "llm", flags: ["unknown-price"] });
  });

  it("agent passes through an expression flag from the sub-node", () => {
    const m = detectProvider(node(`${LC}agent`), [node(`${LC}lmChatOpenAi`, { model: "={{ $json.m }}" })]);
    expect(m.flags).toEqual(["expression-unresolved"]);
  });
});

describe("HTTP Request", () => {
  it("static URL -> host key + parent-domain candidates", () => {
    const m = detectProvider(node(`${BASE}httpRequest`, { url: "https://www.ipqualityscore.com/api/json/ip/x" }));
    expect(m).toEqual({
      kind: "http",
      host: "www.ipqualityscore.com",
      priceKey: "host:www.ipqualityscore.com",
      candidates: ["host:www.ipqualityscore.com", "host:ipqualityscore.com"],
      flags: [],
    });
  });

  it("picks the first candidate with a price when a lookup is given", () => {
    const priced = new Set(["host:ipqualityscore.com"]);
    const m = detectProvider(node(`${BASE}httpRequest`, { url: "https://www.ipqualityscore.com/x" }), [], {
      hasPrice: (k) => priced.has(k),
    });
    expect(m.priceKey).toBe("host:ipqualityscore.com");
  });

  it("falls back to the most specific candidate when nothing is priced", () => {
    const m = detectProvider(node(`${BASE}httpRequest`, { url: "https://api.unknown.dev/x" }), [], { hasPrice: () => false });
    expect(m.priceKey).toBe("host:api.unknown.dev");
  });

  it("keeps a priced sub-domain ahead of its parent", () => {
    const priced = new Set(["host:pro.ip-api.com", "host:ip-api.com"]);
    const m = detectProvider(node(`${BASE}httpRequest`, { url: "https://pro.ip-api.com/json" }), [], {
      hasPrice: (k) => priced.has(k),
    });
    expect(m.priceKey).toBe("host:pro.ip-api.com");
  });

  it("=-prefixed URL without {{ is static", () => {
    expect(detectProvider(node(`${BASE}httpRequest`, { url: "=http://ip-api.com/json" })).host).toBe("ip-api.com");
  });

  it("expression with a literal host resolves the host", () => {
    const m = detectProvider(node(`${BASE}httpRequest`, { url: "=https://api.example.com/v1/{{ $json.id }}" }));
    expect(m.host).toBe("api.example.com");
    expect(m.flags).toEqual([]);
  });

  it.each(["={{ $json.url }}", "=https://{{ $json.host }}/x", "={{ $json.base }}/path"])(
    "expression host %s -> unknown-host + expression-unresolved",
    (url) => {
      const m = detectProvider(node(`${BASE}httpRequest`, { url }));
      expect(m).toEqual({ kind: "http", flags: ["unknown-host", "expression-unresolved"] });
    },
  );

  it("missing URL -> unknown-host", () => {
    expect(detectProvider(node(`${BASE}httpRequest`))).toEqual({ kind: "http", flags: ["unknown-host"] });
  });

  it("HTTP Request tool variant is detected too", () => {
    expect(detectProvider(node(`${BASE}httpRequestTool`, { url: "https://ip-api.com/json" })).priceKey).toBe("host:ip-api.com");
  });
});

describe("host helpers", () => {
  it("parseHost", () => {
    expect(parseHost("https://Api.Example.com:8443/x?y")).toBe("api.example.com");
    expect(parseHost("example.com/path")).toBe("example.com");
    expect(parseHost("http://")).toBeUndefined();
    expect(parseHost("")).toBeUndefined();
  });

  it("hostCandidates", () => {
    expect(hostCandidates("a.b.example.com")).toEqual(["a.b.example.com", "b.example.com", "example.com"]);
    expect(hostCandidates("example.com")).toEqual(["example.com"]);
    expect(hostCandidates("localhost")).toEqual(["localhost"]);
    expect(hostCandidates("10.0.0.1")).toEqual(["10.0.0.1"]);
  });
});

describe("Email", () => {
  it("Gmail with defaults omitted (message/send) -> gmail:send", () => {
    expect(detectProvider(node(`${BASE}gmail`, { sendTo: "a@b.c" }, { typeVersion: 2.1 }))).toEqual({
      kind: "email",
      provider: "gmail",
      priceKey: "gmail:send",
      flags: [],
    });
  });

  it.each([
    { resource: "message", operation: "send" },
    { operation: "reply" },
    { operation: "sendAndWait" },
    { resource: "thread", operation: "reply" },
  ])("Gmail send-like op %o -> gmail:send", (params) => {
    expect(detectProvider(node(`${BASE}gmail`, params)).priceKey).toBe("gmail:send");
  });

  it.each([
    { operation: "getAll" },
    { operation: "addLabels" },
    { resource: "draft", operation: "create" },
    { resource: "label", operation: "create" },
  ])("Gmail non-send op %o -> no key", (params) => {
    const m = detectProvider(node(`${BASE}gmail`, params));
    expect(m).toEqual({ kind: "email", provider: "gmail", flags: [] });
  });

  it("Gmail expression operation -> expression-unresolved", () => {
    expect(detectProvider(node(`${BASE}gmail`, { operation: "={{ $json.op }}" })).flags).toEqual(["expression-unresolved"]);
  });

  it.each([{}, { operation: "send" }, { operation: "sendAndWait" }])("Send Email %o -> smtp:send", (params) => {
    expect(detectProvider(node(`${BASE}emailSend`, params))).toEqual({
      kind: "email",
      provider: "smtp",
      priceKey: "smtp:send",
      flags: [],
    });
  });
});

describe("MCP", () => {
  it("MCP Client Tool endpointUrl -> mcp:<host>", () => {
    const m = detectProvider(node(`${LC}mcpClientTool`, { endpointUrl: "https://mcp.notion.com/mcp" }, { typeVersion: 1.2 }));
    expect(m).toEqual({ kind: "mcp", provider: "mcp", host: "mcp.notion.com", priceKey: "mcp:mcp.notion.com", flags: [] });
  });

  it("MCP Client Tool v1 sseEndpoint", () => {
    const m = detectProvider(node(`${LC}mcpClientTool`, { sseEndpoint: "https://my.example.com/mcp/te/sse" }));
    expect(m.priceKey).toBe("mcp:my.example.com");
  });

  it("MCP Client (step node)", () => {
    expect(detectProvider(node(`${LC}mcpClient`, { endpointUrl: "=https://x.dev/mcp" })).priceKey).toBe("mcp:x.dev");
  });

  it("expression endpoint -> unknown-host + expression-unresolved", () => {
    const m = detectProvider(node(`${LC}mcpClientTool`, { endpointUrl: "={{ $vars.MCP_URL }}" }));
    expect(m).toEqual({ kind: "mcp", provider: "mcp", flags: ["unknown-host", "expression-unresolved"] });
  });

  it("missing endpoint -> unknown-host", () => {
    expect(detectProvider(node(`${LC}mcpClientTool`)).flags).toEqual(["unknown-host"]);
  });
});

describe("Built-ins", () => {
  it.each([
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
  ])("%s -> n8n:%s", (short) => {
    expect(detectProvider(node(BASE + short))).toEqual({
      kind: "builtin",
      provider: "n8n",
      priceKey: `n8n:${short}`,
      flags: [],
    });
  });

  it.each([
    `${BASE}manualTrigger`,
    `${BASE}webhook`,
    `${BASE}scheduleTrigger`,
    `${BASE}formTrigger`,
    `${BASE}executeWorkflowTrigger`,
    `${BASE}errorTrigger`,
    `${BASE}n8nTrigger`,
    `${BASE}gmailTrigger`,
    `${BASE}googleSheetsTrigger`,
    `${BASE}start`,
    `${BASE}cron`,
    `${BASE}interval`,
    `${LC}chatTrigger`,
    `${LC}mcpTrigger`,
    "community-node.somethingtrigger",
  ])("trigger %s -> n8n:trigger", (type) => {
    expect(isTriggerType(type)).toBe(true);
    expect(detectProvider(node(type))).toEqual({
      kind: "builtin",
      provider: "n8n",
      priceKey: "n8n:trigger",
      flags: [],
    });
  });

  it("respondToWebhook is not a trigger", () => {
    expect(isTriggerType(`${BASE}respondToWebhook`)).toBe(false);
  });

  it("every builtin key and n8n:trigger has a free seed entry", () => {
    const seed = JSON.parse(
      readFileSync(new URL("../../../pricing/src/seed.json", import.meta.url), "utf8"),
    ) as { entries: Record<string, { rule: string; provider: string }> };
    for (const key of [...BUILTIN_SHORT_NAMES.map((s) => `n8n:${s}`), "n8n:trigger"]) {
      expect(seed.entries[key], key).toMatchObject({ rule: "free", provider: "n8n" });
    }
  });
});

describe("Unknown", () => {
  it.each([
    `${BASE}slack`,
    `${BASE}airtable`,
    `${BASE}googleSheets`,
    `${LC}memoryBufferWindow`,
    "community-node.foo",
  ])("%s -> unknown", (type) => {
    expect(detectProvider(node(type))).toEqual({ kind: "unknown", flags: ["unknown-type"] });
  });
});

describe("credential safety", () => {
  const SECRET = "sk-THIS-MUST-NEVER-LEAK-123";
  const CRED_ID = "NB9zscGqdry9a3YX";
  const CRED_NAME = "Alice private OpenAI account";

  const poisoned = (type: string, parameters: Record<string, unknown>): N8nNode =>
    ({
      name: "N",
      type,
      parameters,
      credentials: {
        openAiApi: { id: CRED_ID, name: CRED_NAME, data: { apiKey: SECRET }, apiKey: SECRET },
        x: { id: CRED_ID, data: SECRET, apiKey: SECRET, token: SECRET },
      },
    }) as unknown as N8nNode;

  it.each([
    poisoned(`${LC}lmChatOpenAi`, { model: rl("gpt-4o-mini") }),
    poisoned(`${LC}lmChatOpenAi`, { model: "={{ $json.m }}" }),
    poisoned(`${LC}anthropic`, {}),
    poisoned(`${BASE}httpRequest`, { url: "https://api.example.com/x" }),
    poisoned(`${BASE}gmail`, {}),
    poisoned(`${LC}mcpClientTool`, { endpointUrl: "https://mcp.example.com" }),
    poisoned(`${BASE}set`, {}),
    poisoned(`${BASE}slack`, {}),
  ])("no credential id, name or secret in the result (%#)", (n) => {
    const out = JSON.stringify(detectProvider(n, [poisoned(`${LC}lmChatOpenAi`, { model: "gpt-4o" })]));
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(CRED_ID);
    expect(out).not.toContain(CRED_NAME);
  });

  it("agent with a poisoned sub-node leaks nothing", () => {
    const out = JSON.stringify(detectProvider(node(`${LC}agent`), [poisoned(`${LC}lmChatOpenAi`, { model: "gpt-4o" })]));
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(CRED_ID);
  });
});
