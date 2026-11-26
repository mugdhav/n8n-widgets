// Author: Mugdha Vairagade
// Unit tests per cost rule, overrides, the Cloud floor, performance and credential safety.
import { describe, expect, it } from "vitest";
import {
  buildGraph,
  estimate,
  type EvalContext,
  type LayeredTable,
  type Metric,
  type N8nConnections,
  type N8nNode,
  type N8nWorkflow,
} from "@n8n-est/core";
import { cloudPlans, loadBundled, type PriceEntry, type PricingTable } from "@n8n-est/pricing";
import {
  cloudFloorForPlan,
  cloudFloorFromPlan,
  createCostMetric,
  promptText,
  staticPart,
  type DetectProvider,
  type DetectResult,
} from "../src/index.js";
import { detectStub } from "./detect-stub.js";

const LC = "@n8n/n8n-nodes-langchain.";
const common = { provider: "t", label: "t", source: "default" as const, asOf: "2026-11-26", sourceUrl: "https://example.com/p" };
const E = {
  gpt: { ...common, rule: "perToken", inputPerMTok: 1, outputPerMTok: 2 },
  claude: { ...common, rule: "perToken", inputPerMTok: 3, outputPerMTok: 15 },
  call: { ...common, rule: "perCall", pricePerCall: 0.01 },
  char: { ...common, rule: "perChar", pricePerMChar: 10 },
  image: { ...common, rule: "perUnit", unit: "image", pricePerUnit: 0.04 },
  minute: { ...common, rule: "perUnit", unit: "minute", pricePerUnit: 0.5 },
  item: { ...common, rule: "perItem", pricePerItem: 0.002 },
  plan: { ...common, rule: "planBased", note: "subscription" },
  free: { ...common, rule: "free", note: "built-in" },
} satisfies Record<string, PriceEntry>;

const table: LayeredTable<PriceEntry> = {
  default: {
    "openai:gpt-4o-mini": E.gpt,
    "anthropic:claude-sonnet-5-5": E.claude,
    "host:api.paid.com": E.call,
    "n8n-nodes-base.gmail": E.plan,
    "n8n-nodes-base.set": E.free,
  },
};

const items1 = { min: 1, max: 1 };
function ctx(node: N8nNode, attachments: N8nNode[] = [], items = items1): EvalContext {
  const workflow: N8nWorkflow = { nodes: [node, ...attachments], connections: {} };
  return { workflow, graph: buildGraph(workflow), items, attachments, options: {} };
}

/** Detection that always returns `r` (for rules the stub does not cover). */
const fixed = (r: DetectResult): DetectProvider => () => r;

function chain(text: unknown, system?: unknown): N8nNode {
  return {
    name: "Chain",
    type: `${LC}chainLlm`,
    parameters: { promptType: "define", text, ...(system !== undefined ? { options: { systemMessage: system } } : {}) },
  };
}
function lmOpenAi(options: Record<string, unknown> = {}): N8nNode {
  return { name: "Model", type: `${LC}lmChatOpenAi`, parameters: { model: { __rl: true, value: "gpt-4o-mini" }, options } };
}
function lmAnthropic(options: Record<string, unknown> = {}): N8nNode {
  return { name: "Model", type: `${LC}lmChatAnthropic`, parameters: { model: "claude-sonnet-5-5", options } };
}

describe("static text", () => {
  it("keeps plain strings literal and strips `=` and {{ }} from expressions", () => {
    expect(staticPart("abcd")).toEqual({ chars: 4, stripped: false });
    expect(staticPart("a {{ b }}")).toEqual({ chars: 9, stripped: false });
    expect(staticPart("=ab{{ $json.x }}cd{{ y }}")).toEqual({ chars: 4, stripped: true });
    expect(staticPart("=abcd")).toEqual({ chars: 4, stripped: false });
    expect(staticPart(42)).toEqual({ chars: 0, stripped: false });
  });
  it("adds text and options.systemMessage", () => {
    expect(promptText({ text: "abc", options: { systemMessage: "=de{{ x }}" } })).toEqual({ chars: 5, stripped: true });
  });
});

describe("perToken", () => {
  const m = createCostMetric({ prices: table, detect: detectStub });

  it("min = input × in + 1 output token; max uses OpenAI options.maxTokens", () => {
    const ev = m.evaluate(chain("x".repeat(10)), ctx(chain(""), [lmOpenAi({ maxTokens: 100 })]));
    // ceil(10 / 4) = 3 input tokens
    expect(ev.min).toBeCloseTo(3e-6 + 2e-6, 15);
    expect(ev.max).toBeCloseTo(3e-6 + 100 * 2e-6, 15);
    expect(ev.flags).toEqual(["approximate"]);
    expect(ev.rule).toBe("perToken");
    expect(ev.key).toBe("openai:gpt-4o-mini");
  });

  it("uses Anthropic options.maxTokensToSample", () => {
    const ev = m.evaluate(chain("abcd"), ctx(chain(""), [lmAnthropic({ maxTokensToSample: 10 })]));
    expect(ev.min).toBeCloseTo(3e-6 + 15e-6, 15);
    expect(ev.max).toBeCloseTo(3e-6 + 10 * 15e-6, 15);
  });

  it("defaults max output to 4096 and flags static-text-only when an expression was stripped", () => {
    const n = chain("=abcd{{ $json.page }}", "efgh");
    const ev = m.evaluate(n, ctx(n, [lmOpenAi()]));
    // 8 chars -> 2 tokens
    expect(ev.min).toBeCloseTo(2e-6 + 2e-6, 15);
    expect(ev.max).toBeCloseTo(2e-6 + 4096 * 2e-6, 15);
    expect(ev.flags).toEqual(expect.arrayContaining(["static-text-only", "approximate"]));
  });

  it("honours charsPerToken and multiplies by items", () => {
    const m2 = createCostMetric({ prices: table, detect: detectStub, charsPerToken: 2 });
    const n = chain("abcd");
    const ev = m2.evaluate(n, ctx(n, [lmOpenAi({ maxTokens: 1 })], { min: 2, max: 5 }));
    expect(ev.min).toBeCloseTo(2 * (2e-6 + 2e-6), 15);
    expect(ev.max).toBeCloseTo(5 * (2e-6 + 2e-6), 15);
  });

  it("missing model price: excluded + unknown-price", () => {
    const model: N8nNode = { name: "Model", type: `${LC}lmChatOpenAi`, parameters: { model: "gpt-unknown" } };
    const ev = m.evaluate(chain("abc"), ctx(chain("abc"), [model]));
    expect(ev.excluded).toBe(true);
    expect(ev.flags).toContain("unknown-price");
  });
});

describe("perCall", () => {
  const m = createCostMetric({ prices: table, detect: detectStub });
  const http = (extra: Partial<N8nNode> = {}): N8nNode => ({
    name: "HTTP",
    type: "n8n-nodes-base.httpRequest",
    parameters: { url: "https://api.paid.com/x" },
    ...extra,
  });

  it("× items, no retries", () => {
    const ev = m.evaluate(http(), ctx(http(), [], { min: 2, max: 3 }));
    expect(ev.min).toBeCloseTo(0.02, 12);
    expect(ev.max).toBeCloseTo(0.03, 12);
    expect(ev.flags).toEqual([]);
  });

  it("retries raise only the max (× maxTries, default 3)", () => {
    expect(m.evaluate(http({ retryOnFail: true, maxTries: 2 }), ctx(http())).max).toBeCloseTo(0.02, 12);
    const ev = m.evaluate(http({ retryOnFail: true }), ctx(http()));
    expect(ev.min).toBeCloseTo(0.01, 12);
    expect(ev.max).toBeCloseTo(0.03, 12);
    expect(m.evaluate(http({ maxTries: 5 }), ctx(http())).max).toBeCloseTo(0.01, 12);
  });

  it("unknown host: excluded + unknown-host + unknown-price", () => {
    const n = http({ parameters: { url: "https://nowhere.example/x" } });
    const ev = m.evaluate(n, ctx(n));
    expect(ev).toMatchObject({ min: 0, max: 0, excluded: true });
    expect(ev.flags).toEqual(expect.arrayContaining(["unknown-host", "unknown-price"]));
    const expr = http({ parameters: { url: "={{ $json.url }}" } });
    expect(m.evaluate(expr, ctx(expr)).excluded).toBe(true);
  });

  it("tries detection candidates in order", () => {
    const m2 = createCostMetric({
      prices: table,
      detect: fixed({ kind: "http", priceKey: "host:www.api.paid.com", candidates: ["host:www.api.paid.com", "host:api.paid.com"], flags: [] }),
    });
    const ev = m2.evaluate(http(), ctx(http()));
    expect(ev.key).toBe("host:api.paid.com");
    expect(ev.min).toBeCloseTo(0.01, 12);
  });
});

describe("perChar, perUnit, perItem", () => {
  const prices: LayeredTable<PriceEntry> = { default: { "x:char": E.char, "x:image": E.image, "x:minute": E.minute, "x:item": E.item } };
  const node = (parameters: Record<string, unknown>): N8nNode => ({ name: "N", type: "acme.node", parameters });

  it("perChar from static text × items", () => {
    const m = createCostMetric({ prices, detect: fixed({ kind: "unknown", priceKey: "x:char", flags: [] }) });
    const n = node({ text: "=hello{{ $json.name }}" });
    const ev = m.evaluate(n, ctx(n, [], { min: 1, max: 2 }));
    expect(ev.min).toBeCloseTo(5e-5, 15);
    expect(ev.max).toBeCloseTo(1e-4, 15);
    expect(ev.flags).toEqual(expect.arrayContaining(["static-text-only", "approximate"]));
  });

  it("perUnit image reads parameters.n; other units assume 1 per item", () => {
    const img = createCostMetric({ prices, detect: fixed({ kind: "unknown", priceKey: "x:image", flags: [] }) });
    const n = node({ n: 3 });
    const ev = img.evaluate(n, ctx(n));
    expect(ev.min).toBeCloseTo(0.12, 12);
    expect(ev.flags).not.toContain("approximate");
    const min = createCostMetric({ prices, detect: fixed({ kind: "unknown", priceKey: "x:minute", flags: [] }) });
    const ev2 = min.evaluate(node({}), ctx(node({}), [], { min: 2, max: 4 }));
    expect([ev2.min, ev2.max]).toEqual([1, 2]);
    expect(ev2.flags).toContain("approximate");
  });

  it("perItem × items", () => {
    const m = createCostMetric({ prices, detect: fixed({ kind: "unknown", priceKey: "x:item", flags: [] }) });
    const ev = m.evaluate(node({}), ctx(node({}), [], { min: 5, max: 10 }));
    expect(ev.min).toBeCloseTo(0.01, 12);
    expect(ev.max).toBeCloseTo(0.02, 12);
  });
});

describe("planBased, free, unknown, disabled", () => {
  const m = createCostMetric({ prices: table, detect: detectStub });

  it("planBased = 0 + plan-based, not excluded", () => {
    const n: N8nNode = { name: "Mail", type: "n8n-nodes-base.gmail", parameters: {} };
    const ev = m.evaluate(n, ctx(n));
    expect(ev).toMatchObject({ min: 0, max: 0, rule: "planBased" });
    expect(ev.excluded).toBeUndefined();
    expect(ev.flags).toEqual(["plan-based"]);
  });

  it("free = 0, no flag", () => {
    const n: N8nNode = { name: "Set", type: "n8n-nodes-base.set" };
    expect(m.evaluate(n, ctx(n))).toMatchObject({ min: 0, max: 0, flags: [], rule: "free" });
  });

  it("unknown node type and unpriced MCP: excluded + unknown-price", () => {
    const n: N8nNode = { name: "Acme", type: "n8n-nodes-acme.thing" };
    const ev = m.evaluate(n, ctx(n));
    expect(ev.excluded).toBe(true);
    expect(ev.flags).toContain("unknown-price");
    const mcp: N8nNode = { name: "MCP", type: `${LC}mcpClientTool`, parameters: { endpointUrl: "https://mcp.x.com/" } };
    expect(m.evaluate(mcp, ctx(mcp))).toMatchObject({ excluded: true, flags: ["unknown-price"] });
  });

  it("builtin or email kind with no entry: 0, not excluded", () => {
    const m2 = createCostMetric({ prices: { default: {} }, detect: fixed({ kind: "builtin", priceKey: "n8n:x", flags: [] }) });
    const n: N8nNode = { name: "X", type: "n8n-nodes-base.x" };
    const ev = m2.evaluate(n, ctx(n));
    expect(ev).toMatchObject({ min: 0, max: 0, flags: [] });
    expect(ev.excluded).toBeUndefined();
  });

  it("drops detection's unknown flags once a price is found (e.g. user prices a node type)", () => {
    const m2 = createCostMetric({
      prices: { default: {}, user: { "n8n-nodes-acme.thing": E.call } },
      detect: fixed({ kind: "unknown", flags: ["unknown-type"] }),
    });
    const n: N8nNode = { name: "Acme", type: "n8n-nodes-acme.thing" };
    const ev = m2.evaluate(n, ctx(n));
    expect(ev).toMatchObject({ min: 0.01, flags: [], source: "user" });
  });

  it("disabled = 0 + disabled, never plan-based", () => {
    const n: N8nNode = { name: "Mail", type: "n8n-nodes-base.gmail", disabled: true };
    expect(m.evaluate(n, ctx(n))).toMatchObject({ min: 0, max: 0, flags: ["disabled"] });
    const r = estimate({ nodes: [n], connections: {} }, [m]).cost!;
    expect(r.perNode.Mail!.flags).toEqual(["disabled"]);
  });
});

describe("AI Agent tools", () => {
  const agent: N8nNode = { name: "Agent", type: `${LC}agent`, parameters: { text: "abcd" } };
  const mcp: N8nNode = { name: "MCP", type: `${LC}mcpClientTool`, parameters: { endpointUrl: "https://mcp.x.com/mcp" } };

  it("a priced MCP tool raises only the max (one call per item)", () => {
    const m = createCostMetric({ prices: { ...table, user: { "mcp:mcp.x.com": E.call } }, detect: detectStub });
    const ev = m.evaluate(agent, ctx(agent, [lmOpenAi({ maxTokens: 1 }), mcp]));
    expect(ev.min).toBeCloseTo(1e-6 + 2e-6, 15);
    expect(ev.max).toBeCloseTo(1e-6 + 2e-6 + 0.01, 15);
  });

  it("an unpriced MCP tool flags the agent unknown-price without excluding it", () => {
    const m = createCostMetric({ prices: table, detect: detectStub });
    const ev = m.evaluate(agent, ctx(agent, [lmOpenAi({ maxTokens: 1 }), mcp]));
    expect(ev.excluded).toBeUndefined();
    expect(ev.incomplete).toBe(true);
    expect(ev.min).toBeGreaterThan(0);
    expect(ev.flags).toEqual(expect.arrayContaining(["approximate", "unknown-price"]));
    expect(ev.note).toContain("MCP: no price");
  });

  it("a fully priced agent is not incomplete", () => {
    const m = createCostMetric({ prices: table, detect: detectStub });
    const ev = m.evaluate(agent, ctx(agent, [lmOpenAi({ maxTokens: 1 })]));
    expect(ev.incomplete).toBeUndefined();
  });
});

describe("layered overrides", () => {
  const n: N8nNode = { name: "HTTP", type: "n8n-nodes-base.httpRequest", parameters: { url: "https://api.paid.com/" } };
  const p = (v: number): PriceEntry => ({ ...E.call, pricePerCall: v });
  const key = "host:api.paid.com";

  it("node > workflow > user > calibrated > default", () => {
    const layers: LayeredTable<PriceEntry> = {
      default: { [key]: p(1) },
      calibrated: { [key]: p(2) },
      user: { [key]: p(3) },
      workflow: { [key]: p(4) },
      node: { HTTP: p(5) },
    };
    const run = (t: LayeredTable<PriceEntry>) => createCostMetric({ prices: t, detect: detectStub }).evaluate(n, ctx(n));
    expect(run(layers)).toMatchObject({ min: 5, source: "node" });
    expect(run({ ...layers, node: {} })).toMatchObject({ min: 4, source: "workflow" });
    expect(run({ ...layers, node: {}, workflow: {} })).toMatchObject({ min: 3, source: "user" });
    expect(run({ default: layers.default, calibrated: layers.calibrated })).toMatchObject({ min: 2, source: "calibrated" });
    expect(run({ default: layers.default })).toMatchObject({ min: 1, source: "default" });
  });

  it("accepts a PricingTable and defaults to the bundled table", () => {
    const pt: PricingTable = { version: 1, generatedAt: "2026-11-26T00:00:00Z", currency: "USD", entries: { [key]: p(7) } };
    expect(createCostMetric({ prices: pt, detect: detectStub }).evaluate(n, ctx(n)).min).toBe(7);
    const bundled = createCostMetric({ detect: detectStub });
    const model: N8nNode = { name: "Model", type: `${LC}lmChatOpenAi`, parameters: { model: "gpt-4o-mini" } };
    const ev = bundled.evaluate(chain("abcd"), ctx(chain("abcd"), [model]));
    const e = loadBundled().entries["openai:gpt-4o-mini"] as Extract<PriceEntry, { rule: "perToken" }>;
    expect(ev.min).toBeCloseTo((e.inputPerMTok + e.outputPerMTok) / 1e6, 15);
  });
});

describe("n8n Cloud floor (perRun)", () => {
  const w: N8nWorkflow = { nodes: [{ name: "Start", type: "n8n-nodes-base.manualTrigger" }], connections: {} };

  it("absent by default", () => {
    const m = createCostMetric({ prices: table, detect: detectStub });
    expect(m.perRun).toBeUndefined();
    expect(estimate(w, [m]).cost!.perRun).toBeUndefined();
  });

  it("adds the floor once per run; USD note unchanged", () => {
    const m = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.004, currency: "USD", note: "plan" } });
    const r = estimate(w, [m]).cost!;
    expect(r.perRun).toEqual({ min: 0.004, max: 0.004, note: "plan" });
    expect(r.min).toBeCloseTo(0.004, 12);
  });

  it("converts a EUR floor to USD with fxRates and flags it", () => {
    const fx = { "EUR/USD": { rate: 1.1, asOf: "2026-11-26", sourceUrl: "https://www.ecb.europa.eu/x" } };
    const m = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.008, currency: "EUR" }, fxRates: fx });
    const pr = m.perRun!(w, {})!;
    expect(pr.min).toBeCloseTo(0.0088, 12);
    expect(pr.max).toBeCloseTo(0.0088, 12);
    expect(pr.flags).toEqual(["converted-currency"]);
    expect(pr.converted).toEqual({ from: "EUR", amount: 0.008, rate: 1.1, asOf: "2026-11-26", sourceUrl: "https://www.ecb.europa.eu/x" });
    expect(pr.note).toContain("EUR");
    const r = estimate(w, [m]).cost!;
    expect(r.perRun?.converted?.rate).toBe(1.1);
    expect(r.min).toBeCloseTo(0.0088, 12);
  });

  it("takes fxRates from the pricing table, else the bundled table", () => {
    const fx = { "EUR/USD": { rate: 2, asOf: "2026-11-26", sourceUrl: "https://example.com/fx" } };
    const pt: PricingTable = { version: 1, generatedAt: "2026-11-26T00:00:00Z", currency: "USD", entries: {}, fxRates: fx };
    const own = createCostMetric({ prices: pt, detect: detectStub, cloudFloor: { amount: 0.01, currency: "EUR" } });
    expect(own.perRun!(w, {})!.min).toBeCloseTo(0.02, 12);
    const bundledRate = loadBundled().fxRates!["EUR/USD"]!;
    const dflt = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.01, currency: "EUR" } });
    const pr = dflt.perRun!(w, {})!;
    expect(pr.min).toBeCloseTo(0.01 * bundledRate.rate, 12);
    expect(pr.converted?.asOf).toBe(bundledRate.asOf);
  });

  it("keeps a floor unconverted, unflagged and labelled when no rate exists", () => {
    const m = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.008, currency: "EUR" }, fxRates: {} });
    const pr = m.perRun!(w, {})!;
    expect(pr.min).toBe(0.008);
    expect(pr.converted).toBeUndefined();
    expect(pr.flags).toBeUndefined();
    expect(pr.note).toContain("not converted to USD");
  });

  it("a USD floor is not converted", () => {
    const m = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.004, currency: "USD" } });
    const pr = m.perRun!(w, {})!;
    expect(pr.converted).toBeUndefined();
    expect(pr.flags).toBeUndefined();
  });

  it("cloudFloorFromPlan uses the bundled plans and keeps EUR", () => {
    const starter = cloudPlans().starter!;
    const f = cloudFloorFromPlan(starter);
    expect(f.amount).toBeCloseTo(starter.pricePerMonth / starter.includedExecutions, 12);
    expect(f.currency).toBe(starter.currency);
    expect(f.note).toContain("annual");
    expect(cloudFloorForPlan("starter")).toEqual(f);
    expect(cloudFloorForPlan("nope")).toBeUndefined();
  });
});

/* ---------- performance ---------- */

function bigWorkflow(size: number): N8nWorkflow {
  const nodes: N8nNode[] = [{ name: "n0", type: "n8n-nodes-base.manualTrigger" }];
  const connections: N8nConnections = {};
  const link = (a: string, b: string, type = "main"): void => {
    ((connections[a] ??= {})[type] ??= [[]])[0]!.push({ node: b, type, index: 0 });
  };
  let prev = "n0";
  for (let i = 1; nodes.length < size; i++) {
    const name = `n${i}`;
    const kind = i % 4;
    if (kind === 0 && nodes.length + 2 <= size) {
      nodes.push({ name, type: `${LC}chainLlm`, parameters: { text: "=Summarise {{ $json.x }} ".repeat(20) } });
      nodes.push({ ...lmOpenAi({ maxTokens: 200 }), name: `${name}m` });
      link(`${name}m`, name, "ai_languageModel");
    } else if (kind === 1) {
      nodes.push({ name, type: "n8n-nodes-base.httpRequest", parameters: { url: "https://api.paid.com/x" }, retryOnFail: true });
    } else if (kind === 2) {
      nodes.push({ name, type: "n8n-nodes-base.gmail", parameters: {} });
    } else {
      nodes.push({ name, type: "n8n-nodes-base.set" });
    }
    link(prev, name);
    prev = name;
  }
  return { nodes, connections };
}

function median(fn: () => void): number {
  fn(); // warm-up
  const t: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    fn();
    t.push(performance.now() - t0);
  }
  return t.sort((a, b) => a - b)[2]!;
}

describe("performance", () => {
  it("the cost metric adds < 20 ms for a 200-node workflow (median of 5)", () => {
    const w = bigWorkflow(200);
    expect(w.nodes).toHaveLength(200);
    const cost = createCostMetric({ prices: table, detect: detectStub });
    const none: Metric = { id: "none", unit: "n", evaluate: () => ({ min: 0, max: 0, flags: [] }) };
    const base = median(() => estimate(w, [none]));
    const withCost = median(() => estimate(w, [cost]));
    expect(estimate(w, [cost]).cost!.max).toBeGreaterThan(0);
    expect(withCost - base).toBeLessThan(20);
  });
});

/* ---------- credential safety ---------- */

describe("credentials", () => {
  it("no credential id or secret-looking value appears in the result JSON", () => {
    const secrets = ["cred-id-7f3a91", "sk-live-SECRET-0000", "Bearer-TOKEN-1234", "hunter2-password"];
    const cred = (type: string) => ({
      [type]: { id: secrets[0], name: "My account", apiKey: secrets[1], accessToken: secrets[2], password: secrets[3] },
    });
    const model: N8nNode = { ...lmOpenAi({ maxTokens: 10 }), credentials: cred("openAiApi") as N8nNode["credentials"] };
    const w: N8nWorkflow = {
      nodes: [
        { name: "Start", type: "n8n-nodes-base.manualTrigger" },
        { name: "Chain", type: `${LC}chainLlm`, parameters: { text: "hello" } },
        model,
        { name: "HTTP", type: "n8n-nodes-base.httpRequest", parameters: { url: "https://api.paid.com/" }, credentials: cred("httpHeaderAuth") as N8nNode["credentials"] },
        { name: "Mail", type: "n8n-nodes-base.gmail", credentials: cred("gmailOAuth2") as N8nNode["credentials"] },
      ],
      connections: {
        Start: { main: [[{ node: "Chain", type: "main", index: 0 }]] },
        Chain: { main: [[{ node: "HTTP", type: "main", index: 0 }]] },
        HTTP: { main: [[{ node: "Mail", type: "main", index: 0 }]] },
        Model: { ai_languageModel: [[{ node: "Chain", type: "ai_languageModel", index: 0 }]] },
      },
    };
    const m = createCostMetric({ prices: table, detect: detectStub, cloudFloor: { amount: 0.001, currency: "USD" } });
    const json = JSON.stringify(estimate(w, [m]));
    for (const s of secrets) expect(json).not.toContain(s);
    expect(json).not.toMatch(/apiKey|accessToken|password/);
  });
});
