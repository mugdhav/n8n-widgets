// Author: Mugdha Vairagade
// Node coverage for n8n 3.x (primary) and 2.x (best effort): default models, AI Agent v2 / v3 and
// AI Agent Tool v3 with attached models and tools, the Chat node, nodes removed in 3.0, and an audit of
// the common node set (detected, time rule, cost rule) through the real adapter, time floors and prices.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { estimate, type N8nNode, type N8nWorkflow } from "@n8n-est/core";
import { createCostMetric } from "@n8n-est/cost";
import { loadBundled, type PriceEntry } from "@n8n-est/pricing";
import { createTimeMetric } from "@n8n-est/time";
import { ANTHROPIC_CHAT_MODEL_DEFAULTS, OPENAI_CHAT_MODEL_DEFAULT_3X, detectProvider } from "./index";

const LC = "@n8n/n8n-nodes-langchain.";
const BASE = "n8n-nodes-base.";

function node(type: string, typeVersion: number, parameters: Record<string, unknown> = {}, name = "N"): N8nNode {
  return { name, type, typeVersion, parameters };
}
const rl = (value: string) => ({ __rl: true, mode: "list", value });

describe("default model when the model parameter is absent", () => {
  it("OpenAI Chat Model (any typeVersion 1 to 1.3) -> the n8n 3.x default, flagged as assumed", () => {
    for (const v of [1, 1.1, 1.2, 1.3]) {
      const m = detectProvider(node(`${LC}lmChatOpenAi`, v, { options: {} }));
      expect(m, `v${v}`).toMatchObject({
        kind: "llm",
        provider: "openai",
        model: OPENAI_CHAT_MODEL_DEFAULT_3X,
        priceKey: `openai:${OPENAI_CHAT_MODEL_DEFAULT_3X}`,
        defaultModel: true,
        flags: [],
      });
    }
  });

  it("the 3.x default is a model the bundled price list has", () => {
    expect(loadBundled().entries[`openai:${OPENAI_CHAT_MODEL_DEFAULT_3X}`]).toBeDefined();
  });

  it("an explicit model is never replaced and is not flagged", () => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-4o-mini") }));
    expect(m.priceKey).toBe("openai:gpt-4o-mini");
    expect(m.defaultModel).toBeUndefined();
  });

  it("an expression or empty model is not a default", () => {
    expect(detectProvider(node(`${LC}lmChatOpenAi`, 1.3, { model: "={{ $json.m }}" })).flags).toContain("expression-unresolved");
    const empty = detectProvider(node(`${LC}lmChatOpenAi`, 1.3, { model: rl("") }));
    expect(empty.defaultModel).toBeUndefined();
    expect(empty.flags).toContain("unknown-price");
  });

  it("an unknown (newer) typeVersion keeps the unknown-price behaviour", () => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, 2, {}));
    expect(m).toMatchObject({ kind: "llm", flags: ["unknown-price"] });
    expect(m.priceKey).toBeUndefined();
    expect(m.defaultModel).toBeUndefined();
  });

  it("a custom base URL with no model is not priced as OpenAI", () => {
    const m = detectProvider(node(`${LC}lmChatOpenAi`, 1.3, { options: { baseURL: "https://openrouter.ai/api/v1" } }));
    expect(m.priceKey).toBeUndefined();
    expect(m.flags).toContain("unknown-price");
  });

  it("the OpenAI app node (modelId) has no default here", () => {
    expect(detectProvider(node(`${LC}openAi`, 2, {}))).toMatchObject({ flags: ["unknown-price"] });
  });

  it.each([
    [1.3, "claude-sonnet-4-5"],
    [1.4, "claude-sonnet-4-6"],
    [1.5, "claude-sonnet-4-6"],
    [1.6, "claude-sonnet-5"],
  ])("Anthropic Chat Model v%s -> %s", (v, key) => {
    const m = detectProvider(node(`${LC}lmChatAnthropic`, v, { options: {} }));
    expect(m).toMatchObject({ kind: "llm", provider: "anthropic", priceKey: `anthropic:${key}`, defaultModel: true });
    expect(loadBundled().entries[`anthropic:${key}`]).toBeDefined();
  });

  it("Anthropic Chat Model v1 to v1.2 keeps the unknown-price behaviour (default not certain)", () => {
    for (const v of [1, 1.1, 1.2]) {
      const m = detectProvider(node(`${LC}lmChatAnthropic`, v, {}));
      expect(m, `v${v}`).toMatchObject({ kind: "llm", flags: ["unknown-price"] });
      expect(m.defaultModel).toBeUndefined();
    }
    expect(ANTHROPIC_CHAT_MODEL_DEFAULTS.every((d) => d.from >= 1.3)).toBe(true);
  });

  it("the default model carries through an AI Agent v3 and an AI Agent Tool v3", () => {
    const model = node(`${LC}lmChatOpenAi`, 1.3, {}, "Model");
    for (const [type, v] of [[`${LC}agent`, 3], [`${LC}agentTool`, 3]] as const) {
      const m = detectProvider(node(type, v), [model]);
      expect(m, type).toMatchObject({ kind: "llm", priceKey: `openai:${OPENAI_CHAT_MODEL_DEFAULT_3X}`, defaultModel: true });
    }
  });
});

describe("AI Agent v2 / v3 and AI Agent Tool v3", () => {
  const tool = node(`${BASE}httpRequestTool`, 4.2, { url: "https://ipqualityscore.com/api" }, "Tool");
  const memory = node(`${LC}memoryBufferWindow`, 1.3, {}, "Memory");

  it.each([
    [`${LC}agent`, 2],
    [`${LC}agent`, 2.2],
    [`${LC}agent`, 3],
    [`${LC}agent`, 3.1],
    [`${LC}agentTool`, 2.2],
    [`${LC}agentTool`, 3],
  ])("%s v%s takes the model from its ai_languageModel sub-node, ignoring tools and memory", (type, v) => {
    const model = node(`${LC}lmChatAnthropic`, 1.6, { model: rl("claude-sonnet-5") }, "Model");
    const m = detectProvider(node(type, v), [tool, memory, model]);
    expect(m).toMatchObject({ kind: "llm", provider: "anthropic", priceKey: "anthropic:claude-sonnet-5", flags: [] });
  });

  it("without a model it is llm / unknown-price", () => {
    expect(detectProvider(node(`${LC}agent`, 3), [tool, memory])).toMatchObject({ kind: "llm", flags: ["unknown-price"] });
  });

  it("tools are recognised as tools (kind http, priced by host)", () => {
    expect(detectProvider(tool)).toMatchObject({ kind: "http", host: "ipqualityscore.com" });
  });

  /** A workflow: trigger -> parent -> (nothing), with the sub-nodes attached by ai_* connections. */
  function wf(parent: N8nNode, subs: Array<[N8nNode, string, string]>, extra: N8nNode[] = []): N8nWorkflow {
    const connections: N8nWorkflow["connections"] = {
      T: { main: [[{ node: parent.name, type: "main", index: 0 }]] },
    };
    for (const [n, type, to] of subs) {
      connections[n.name] = { [type]: [[{ node: to, type, index: type === "ai_languageModel" && n.name === "Fallback" ? 1 : 0 }]] };
    }
    return { nodes: [node(`${BASE}manualTrigger`, 1, {}, "T"), parent, ...subs.map(([n]) => n), ...extra], connections };
  }

  const cost = createCostMetric({ detect: detectProvider });
  const time = createTimeMetric();

  it("agent v3: model + tool + memory run through time and cost without unknowns", () => {
    const model = node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-5-mini"), options: { maxTokens: 100 } }, "Model");
    const agent = node(`${LC}agent`, 3, { text: "Hello" }, "Agent");
    const r = estimate(wf(agent, [[model, "ai_languageModel", "Agent"], [tool, "ai_tool", "Agent"], [memory, "ai_memory", "Agent"]]), [time, cost]);
    expect(r.time!.unknownNodes).toEqual([]);
    expect(r.time!.max).toBe(60_000);
    expect(r.cost!.perNode.Agent!.flags).toContain("approximate");
    expect(r.cost!.perNode.Agent!.key).toBe("openai:gpt-5-mini");
    expect(Object.keys(r.cost!.perNode).sort()).toEqual(["Agent", "T"]);
  });

  it("agent tool v3 attached to an agent: its own model call is added to the max, not the min", () => {
    const model = node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-5-mini"), options: { maxTokens: 100 } }, "Model");
    const helperModel = node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-5-mini"), options: { maxTokens: 1000 } }, "Helper Model");
    const helper = node(`${LC}agentTool`, 3, { text: "Look it up." }, "Helper");
    const without = estimate(wf(node(`${LC}agent`, 3, { text: "Hello" }, "Agent"), [[model, "ai_languageModel", "Agent"]]), [cost]).cost!;
    const withTool = estimate(
      wf(node(`${LC}agent`, 3, { text: "Hello" }, "Agent"), [
        [model, "ai_languageModel", "Agent"],
        [helper, "ai_tool", "Agent"],
        [helperModel, "ai_languageModel", "Helper"],
      ]),
      [cost],
    ).cost!;
    expect(withTool.min).toBeCloseTo(without.min, 12);
    expect(withTool.max).toBeGreaterThan(without.max);
    expect(withTool.incomplete).toBe(false);
    expect(withTool.perNode.Agent!.note).toMatch(/Helper: sub-agent/);
  });

  it("agent tool with a model that has no price makes the agent incomplete (not silently free)", () => {
    const model = node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-5-mini") }, "Model");
    const helperModel = node(`${LC}lmChatOllama`, 1, { model: "llama3" }, "Helper Model");
    const helper = node(`${LC}agentTool`, 3, { text: "Look it up." }, "Helper");
    const r = estimate(
      wf(node(`${LC}agent`, 3, {}, "Agent"), [
        [model, "ai_languageModel", "Agent"],
        [helper, "ai_tool", "Agent"],
        [helperModel, "ai_languageModel", "Helper"],
      ]),
      [cost],
    ).cost!;
    expect(r.incomplete).toBe(true);
    expect(r.unknownNodes).toEqual(["Agent"]);
  });

  it("agent v3 with a fallback model (input 1): the primary model on input 0 is priced", () => {
    // The fallback is listed first in the JSON on purpose.
    const fallback = node(`${LC}lmChatOpenAi`, 1.3, { model: rl("gpt-5-mini") }, "Fallback");
    const primary = node(`${LC}lmChatAnthropic`, 1.6, { model: rl("claude-sonnet-5") }, "Primary");
    const r = estimate(
      wf(node(`${LC}agent`, 3, { text: "Hello", needsFallback: true }, "Agent"), [
        [fallback, "ai_languageModel", "Agent"],
        [primary, "ai_languageModel", "Agent"],
      ]),
      [cost],
    ).cost!;
    expect(r.perNode.Agent!.key).toBe("anthropic:claude-sonnet-5");
  });
});

describe("Chat node and nodes removed in n8n 3.0", () => {
  it("the Chat node (any version) is a free built-in, not an unknown type", () => {
    for (const v of [1, 1.1, 1.3]) {
      expect(detectProvider(node(`${LC}chat`, v, { operation: "sendAndWait" }))).toMatchObject({
        kind: "builtin",
        priceKey: "n8n:chat",
        flags: [],
      });
    }
  });

  it.each(["function", "functionItem", "itemLists", "htmlExtract"])("legacy %s is still detected as a built-in", (short) => {
    expect(detectProvider(node(`${BASE}${short}`, 1))).toMatchObject({ kind: "builtin", priceKey: `n8n:${short}`, flags: [] });
  });

  it.each(["cron", "interval", "start"])("legacy trigger %s is still a trigger", (short) => {
    expect(detectProvider(node(`${BASE}${short}`, 1))).toMatchObject({ kind: "builtin", priceKey: "n8n:trigger" });
  });

  it("the legacy HTTP Request Tool (toolHttpRequest) is still detected by host", () => {
    expect(detectProvider(node(`${LC}toolHttpRequest`, 1.1, { url: "https://example.com/x" }))).toMatchObject({
      kind: "http",
      host: "example.com",
    });
  });
});

/* ---------- fixture 18 through the REAL adapter ---------- */

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../fixtures");
const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;

describe("fixture 18 with the real provider detection", () => {
  it("prices the default-model agent and the agent tool as the hand-computed expected file says", () => {
    const tp = readJson<{ entries: Record<string, { provider: string; inputPerMTok: number; outputPerMTok: number; asOf: string }> }>(
      join(FIXTURES, "test-prices.json"),
    );
    const entries: Record<string, PriceEntry> = {};
    for (const [key, t] of Object.entries(tp.entries)) {
      if (t.inputPerMTok === undefined) continue;
      entries[key] = {
        provider: t.provider,
        label: key,
        source: "default",
        asOf: t.asOf,
        sourceUrl: "https://example.com/test-prices",
        rule: "perToken",
        inputPerMTok: t.inputPerMTok,
        outputPerMTok: t.outputPerMTok,
      };
    }
    const exp = readJson<{ cost: { min: number; max: number } }>(join(FIXTURES, "synthetic/18-agent-v3-default-model.expected.json"));
    const wfl = readJson<N8nWorkflow>(join(FIXTURES, "synthetic/18-agent-v3-default-model.json"));
    const metric = createCostMetric({ prices: { default: entries }, detect: detectProvider, defaultMaxOutputTokens: 4096 });
    const r = estimate(wfl, [metric]).cost!;
    expect(Math.abs(r.min - exp.cost.min)).toBeLessThan(1e-9);
    expect(Math.abs(r.max - exp.cost.max)).toBeLessThan(1e-9);
    expect(r.incomplete).toBe(false);
    expect(r.perNode["Support Agent"]!.note).toMatch(/default model assumed \(gpt-6\.1-terra\)/);
  });
});

/* ---------- audit of the common node set ---------- */

type CostRule = "free" | "plan-based" | "unknown-price" | "llm";

interface AuditRow {
  label: string;
  type: string;
  typeVersion: number;
  parameters?: Record<string, unknown>;
  cost: CostRule;
}

const AUDIT: AuditRow[] = [
  { label: "Webhook", type: `${BASE}webhook`, typeVersion: 2, cost: "free" },
  { label: "Schedule Trigger", type: `${BASE}scheduleTrigger`, typeVersion: 1.2, cost: "free" },
  { label: "Manual Trigger", type: `${BASE}manualTrigger`, typeVersion: 1, cost: "free" },
  { label: "HTTP Request", type: `${BASE}httpRequest`, typeVersion: 4.2, parameters: { url: "https://unpriced.example.com" }, cost: "unknown-price" },
  { label: "Code", type: `${BASE}code`, typeVersion: 2, cost: "free" },
  { label: "Edit Fields (Set)", type: `${BASE}set`, typeVersion: 3.4, cost: "free" },
  { label: "If", type: `${BASE}if`, typeVersion: 2.3, cost: "free" },
  { label: "Switch", type: `${BASE}switch`, typeVersion: 3.2, cost: "free" },
  { label: "Merge", type: `${BASE}merge`, typeVersion: 3, cost: "free" },
  { label: "Wait", type: `${BASE}wait`, typeVersion: 1.1, cost: "free" },
  { label: "Loop Over Items", type: `${BASE}splitInBatches`, typeVersion: 3, cost: "free" },
  { label: "Respond to Webhook", type: `${BASE}respondToWebhook`, typeVersion: 1.1, cost: "free" },
  { label: "Execute Workflow", type: `${BASE}executeWorkflow`, typeVersion: 1.2, cost: "free" },
  { label: "AI Agent v2", type: `${LC}agent`, typeVersion: 2.2, cost: "llm" },
  { label: "AI Agent v3", type: `${LC}agent`, typeVersion: 3, cost: "llm" },
  { label: "Gmail", type: `${BASE}gmail`, typeVersion: 2.1, cost: "plan-based" },
  { label: "Send Email", type: `${BASE}emailSend`, typeVersion: 2.1, cost: "plan-based" },
  { label: "Slack", type: `${BASE}slack`, typeVersion: 2.3, cost: "unknown-price" },
  { label: "Chat node", type: `${LC}chat`, typeVersion: 1.3, cost: "free" },
];

describe("audit of the common node set (real detection, default floors, bundled prices)", () => {
  const time = createTimeMetric();
  const cost = createCostMetric({ detect: detectProvider });

  it.each(AUDIT)("$label: detected, has a time rule, has a cost result ($cost)", (row) => {
    const sub = node(`${LC}lmChatOpenAi`, 1.3, {}, "Model"); // default model: priced from the bundled list
    const n: N8nNode = { name: "Node", type: row.type, typeVersion: row.typeVersion, ...(row.parameters ? { parameters: row.parameters } : {}) };
    const trigger = row.type.toLowerCase().endsWith("trigger") || row.type === `${BASE}webhook`;
    const nodes = trigger ? [n] : [node(`${BASE}manualTrigger`, 1, {}, "T"), n];
    const connections: N8nWorkflow["connections"] = trigger ? {} : { T: { main: [[{ node: "Node", type: "main", index: 0 }]] } };
    if (row.cost === "llm") {
      nodes.push(sub);
      connections.Model = { ai_languageModel: [[{ node: "Node", type: "ai_languageModel", index: 0 }]] };
    }
    const r = estimate({ nodes, connections }, [time, cost]);
    const t = r.time!.perNode.Node!;
    const c = r.cost!.perNode.Node!;

    expect(t.flags, "time: a rule exists").not.toContain("unknown-type");
    // Slack is a service we do not price: it stays an unknown type (unknown-price), by design.
    const det = detectProvider(n, row.cost === "llm" ? [sub] : []);
    expect(det.kind === "unknown", "detected").toBe(row.label === "Slack");

    switch (row.cost) {
      case "free":
        expect(c.excluded).toBeFalsy();
        expect(c.max).toBe(0);
        expect(c.flags).not.toContain("unknown-price");
        break;
      case "plan-based":
        expect(c.flags).toContain("plan-based");
        expect(c.excluded).toBeFalsy();
        break;
      case "llm":
        expect(c.excluded).toBeFalsy();
        expect(c.min).toBeGreaterThan(0);
        expect(c.flags).toContain("approximate");
        expect(c.note).toMatch(/default model assumed/);
        break;
      case "unknown-price":
        expect(c.excluded).toBe(true);
        expect(c.flags).toContain("unknown-price");
        expect(r.cost!.incomplete).toBe(true);
        break;
    }
  });
});
