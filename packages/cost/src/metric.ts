// Author: Mugdha Vairagade
// The cost metric (USD per run). An estimate, not a bill.
import {
  resolveLayered,
  type EvalContext,
  type Flag,
  type LayeredTable,
  type Metric,
  type N8nNode,
  type N8nWorkflow,
  type NodeEvaluation,
  type PerRunValue,
  type Resolved,
} from "@n8n-est/core";
import {
  cloudPlans,
  convertToUsd,
  loadBundled,
  type CloudPlan,
  type FxRates,
  type PriceEntry,
  type PricingTable,
  type UsdAmount,
} from "@n8n-est/pricing";
import { promptText, tokensFor } from "./text.js";
import type { CloudFloor, CostMetricOptions, DetectResult, ProviderKind } from "./types.js";

export const DEFAULT_CHARS_PER_TOKEN = 4;
export const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
/** n8n's default `maxTries` when "Retry On Fail" is on and no value is set. */
const DEFAULT_MAX_TRIES = 3;

/** Kinds that have a real per-use price; a missing entry excludes the node. */
const PRICED_KINDS: readonly ProviderKind[] = ["llm", "http", "mcp", "unknown"];
/** Sub-node kinds that are tool calls with their own price (on an AI Agent). */
const TOOL_KINDS: readonly ProviderKind[] = ["http", "mcp", "email"];
const UNKNOWN_DETECT_FLAGS: readonly Flag[] = ["unknown-type", "unknown-price", "unknown-host"];
const LM_PREFIX = "@n8n/n8n-nodes-langchain.lm";

function isPricingTable(p: PricingTable | LayeredTable<PriceEntry>): p is PricingTable {
  return "entries" in p && typeof (p as PricingTable).entries === "object";
}

function toLayered(p: PricingTable | LayeredTable<PriceEntry> | undefined): LayeredTable<PriceEntry> {
  if (!p) return { default: loadBundled().entries };
  return isPricingTable(p) ? { default: p.entries } : p;
}

function uniq(keys: Array<string | undefined>): string[] {
  const out: string[] = [];
  for (const k of keys) if (k && !out.includes(k)) out.push(k);
  return out;
}

/** Static non-negative number, or undefined (missing, expression, garbage). */
function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && !v.startsWith("=") && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function tries(node: N8nNode): number {
  if (!node.retryOnFail) return 1;
  return Math.max(1, Math.floor(num(node.maxTries) ?? DEFAULT_MAX_TRIES));
}

function addFlag(flags: Flag[], f: Flag): void {
  if (!flags.includes(f)) flags.push(f);
}

function mul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : a * b;
}

const isLm = (n: N8nNode): boolean => n.type.startsWith(LM_PREFIX);

/** The model sub-node of an AI root, or the node itself (OpenAI / Anthropic app nodes). */
function modelNode(node: N8nNode, attachments: N8nNode[]): N8nNode {
  return attachments.find(isLm) ?? node;
}

/**
 * Attachments with the language models first, in the order of the input they connect to. An AI Agent
 * (v2.1 and later) with "Enable Fallback Model" has a primary model on input 0 and a fallback on
 * input 1. The primary one is what the estimate prices; the fallback only runs after a failure.
 * Other attachments keep their order.
 */
function orderAttachments(parent: string, attachments: N8nNode[], workflow: N8nWorkflow): N8nNode[] {
  const lms = attachments.filter(isLm);
  if (lms.length < 2) return attachments;
  const inputIndex = (a: N8nNode): number => {
    for (const targets of workflow.connections?.[a.name]?.ai_languageModel ?? []) {
      for (const t of targets ?? []) if (t.node === parent) return t.index ?? 0;
    }
    return 0;
  };
  const sorted = lms.map((a, i) => ({ a, i, k: inputIndex(a) })).sort((x, y) => x.k - y.k || x.i - y.i);
  return [...sorted.map((x) => x.a), ...attachments.filter((a) => !isLm(a))];
}

function maxOutputTokens(model: N8nNode, fallback: number): number {
  const p = model.parameters ?? {};
  const o = (p.options ?? {}) as Record<string, unknown>;
  // OpenAI: options.maxTokens; Anthropic: options.maxTokensToSample.
  const v = num(o.maxTokens) ?? num(o.maxTokensToSample) ?? num(p.maxTokens) ?? num(p.maxTokensToSample);
  return v !== undefined && v >= 1 ? Math.floor(v) : fallback;
}

/** Units for a perUnit entry, from the parameter where it is obvious, else 1 per item. */
function unitsPerItem(entry: Extract<PriceEntry, { rule: "perUnit" }>, node: N8nNode): { n: number; guessed: boolean } {
  const p = node.parameters ?? {};
  const o = (p.options ?? {}) as Record<string, unknown>;
  if (entry.unit === "image") {
    const n = num(p.n) ?? num(o.n) ?? num(p.numberOfImages) ?? num(o.numberOfImages);
    if (n !== undefined && n >= 1) return { n, guessed: false };
  }
  return { n: 1, guessed: true };
}

interface Lookup {
  resolved?: Resolved<PriceEntry>;
  det: DetectResult;
}

/** Build a cost metric. Provider detection is injected (`opts.detect`). */
export function createCostMetric(opts: CostMetricOptions): Metric {
  const table = toLayered(opts.prices);
  const cpt = opts.charsPerToken && opts.charsPerToken > 0 ? opts.charsPerToken : DEFAULT_CHARS_PER_TOKEN;
  const defaultMaxOut = opts.defaultMaxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const has = (key: string): boolean => resolveLayered(table, "\u0000", key) !== undefined;

  const lookup = (node: N8nNode, attachments: N8nNode[]): Lookup => {
    const det = opts.detect(node, attachments, { hasPrice: has });
    for (const key of uniq([det.priceKey, ...(det.candidates ?? []), node.type])) {
      const resolved = resolveLayered(table, node.name, key);
      if (resolved) return { resolved, det };
    }
    return { det };
  };

  /** Token cost of one model call of `node` (agent, chain or app node), model sub-node taken from `attachments`. */
  const tokenCost = (
    node: N8nNode,
    attachments: N8nNode[],
    e: Extract<PriceEntry, { rule: "perToken" }>,
  ): { min: number; max: number; inTokens: number; maxOut: number; stripped: boolean } => {
    const text = promptText(node.parameters);
    const inTokens = tokensFor(text.chars, cpt);
    const inCost = (inTokens * e.inputPerMTok) / 1e6;
    const outRate = e.outputPerMTok / 1e6;
    const maxOut = maxOutputTokens(modelNode(node, attachments), defaultMaxOut);
    return { min: inCost + outRate, max: inCost + maxOut * outRate, inTokens, maxOut, stripped: text.stripped };
  };

  /** The resolved sub-nodes attached to `sub` (for example the model of an AI Agent Tool), primary model first. */
  const subAttachments = (sub: N8nNode, ctx: EvalContext): N8nNode[] =>
    orderAttachments(
      sub.name,
      (ctx.graph.attachments.get(sub.name) ?? [])
        .map((n) => ctx.graph.nodes.get(n))
        .filter((n): n is N8nNode => n !== undefined),
      ctx.workflow,
    );

  /**
   * Extra max (and flags) from priced tool sub-nodes of an AI Agent. Tools may not be called: min 0.
   * `missing` is true when a tool has no price: the parent's value still counts but is incomplete.
   * An AI Agent Tool (a sub-agent) is priced by its own model, at most one call per item, plus its own
   * tools. `seen` stops a loop of sub-agents.
   */
  const toolCost = (
    attachments: N8nNode[],
    ctx: EvalContext,
    flags: Flag[],
    notes: string[],
    seen: Set<string> = new Set(),
  ): { extra: number; missing: boolean } => {
    let extra = 0;
    let missing = false;
    for (const sub of attachments) {
      if (isLm(sub) || sub.disabled || seen.has(sub.name)) continue;
      const subAtt = subAttachments(sub, ctx);
      const { resolved, det } = lookup(sub, subAtt);
      if (det.kind === "llm") {
        // A sub-agent: its model call is part of the parent's run when the agent calls the tool.
        seen.add(sub.name);
        const e = resolved?.value;
        if (e?.rule !== "perToken") {
          addFlag(flags, "unknown-price");
          notes.push(`${sub.name}: no price for its model`);
          missing = true;
        } else {
          extra += tokenCost(sub, subAtt, e).max * ctx.items.max * tries(sub);
          addFlag(flags, "approximate");
          notes.push(`${sub.name}: sub-agent, at most one model call per item assumed${det.defaultModel ? ", default model assumed" : ""}`);
        }
        const inner = toolCost(subAtt, ctx, flags, notes, seen);
        extra += inner.extra * tries(sub); // already per item (items.max) inside
        missing ||= inner.missing;
        continue;
      }
      if (!TOOL_KINDS.includes(det.kind)) continue;
      if (!resolved) {
        if (det.kind === "email") continue;
        if (det.kind === "http") addFlag(flags, "unknown-host");
        addFlag(flags, "unknown-price");
        notes.push(`${sub.name}: no price`);
        missing = true;
        continue;
      }
      const e = resolved.value;
      const t = tries(sub);
      if (e.rule === "planBased") addFlag(flags, "plan-based");
      else if (e.rule === "perCall") extra += e.pricePerCall * ctx.items.max * t;
      else if (e.rule === "perItem") extra += e.pricePerItem * ctx.items.max * t;
      else if (e.rule === "perUnit") extra += e.pricePerUnit * ctx.items.max * t;
    }
    if (extra > 0) notes.push("tool calls: at most one per item assumed");
    return { extra, missing };
  };

  const metric: Metric = {
    id: "cost",
    unit: "USD",
    evaluate(node: N8nNode, ctx: EvalContext): NodeEvaluation {
      if (node.disabled) return { min: 0, max: 0, flags: ["disabled"], rule: "disabled" };
      const attached = orderAttachments(node.name, ctx.attachments, ctx.workflow);
      const { resolved, det } = lookup(node, attached);
      const flags: Flag[] = det.flags.filter((f) => !(resolved && UNKNOWN_DETECT_FLAGS.includes(f)));
      const items = ctx.items;
      const assumedModel = det.defaultModel && det.model ? `default model assumed (${det.model}): no model set in the workflow` : undefined;

      if (!resolved) {
        if (!PRICED_KINDS.includes(det.kind)) {
          return { min: 0, max: 0, flags, rule: "none", ...(det.priceKey ? { key: det.priceKey } : {}), note: "no price entry; no marginal cost assumed" };
        }
        if (det.kind === "http") addFlag(flags, "unknown-host");
        addFlag(flags, "unknown-price");
        return {
          min: 0,
          max: 0,
          excluded: true,
          flags,
          ...(det.priceKey ? { key: det.priceKey } : {}),
          note: [det.priceKey ? `no price for ${det.priceKey}` : "no price key", assumedModel].filter(Boolean).join("; "),
        };
      }

      const e = resolved.value;
      const t = tries(node);
      const notes: string[] = [];
      let min = 0;
      let max = 0;
      switch (e.rule) {
        case "perToken": {
          const c = tokenCost(node, attached, e);
          min = mul(c.min, items.min);
          max = mul(c.max, items.max) * t;
          if (c.stripped) addFlag(flags, "static-text-only");
          addFlag(flags, "approximate");
          notes.push(`${c.inTokens} input tokens (static text, ${cpt} chars/token), 1..${c.maxOut} output tokens`);
          if (assumedModel) notes.push(assumedModel);
          break;
        }
        case "perCall":
          min = e.pricePerCall * items.min;
          max = e.pricePerCall * items.max * t;
          break;
        case "perChar": {
          const text = promptText(node.parameters, ["input", "content"]);
          const per = (text.chars * e.pricePerMChar) / 1e6;
          min = per * items.min;
          max = per * items.max * t;
          if (text.stripped) addFlag(flags, "static-text-only");
          addFlag(flags, "approximate");
          break;
        }
        case "perUnit": {
          const u = unitsPerItem(e, node);
          min = e.pricePerUnit * u.n * items.min;
          max = e.pricePerUnit * u.n * items.max * t;
          if (u.guessed) {
            addFlag(flags, "approximate");
            notes.push(`1 ${e.unit} per item assumed`);
          }
          break;
        }
        case "perItem":
          min = e.pricePerItem * items.min;
          max = e.pricePerItem * items.max * t;
          break;
        case "planBased":
          addFlag(flags, "plan-based");
          notes.push(e.note);
          break;
        case "free":
          break;
      }
      const tools = toolCost(attached, ctx, flags, notes);
      max += tools.extra;
      const ev: NodeEvaluation = { min, max, flags, rule: e.rule, source: resolved.source, key: resolved.key };
      if (tools.missing) ev.incomplete = true;
      if (notes.length > 0) ev.note = notes.join("; ");
      return ev;
    },
  };

  if (opts.cloudFloor) {
    const pr = floorPerRun(opts.cloudFloor, fxRatesFor(opts));
    metric.perRun = () => ({ ...pr, ...(pr.flags ? { flags: [...pr.flags] } : {}) });
  }
  return metric;
}

/** fxRates for conversion: explicit option, else the given pricing table's, else the bundled table's. */
function fxRatesFor(opts: CostMetricOptions): FxRates | undefined {
  if (opts.fxRates) return opts.fxRates;
  if (opts.prices && isPricingTable(opts.prices) && opts.prices.fxRates) return opts.prices.fxRates;
  return loadBundled().fxRates;
}

/**
 * The per-run value of a Cloud floor, in USD. A non-USD floor is converted with `fxRates`
 * and carries `converted` plus the `converted-currency` flag. With no rate for its currency
 * the amount is kept unconverted and the note says so (the UI must label it).
 */
function floorPerRun(f: CloudFloor, fxRates: FxRates | undefined): PerRunValue {
  const base = f.note ?? "n8n Cloud per-execution floor";
  if (f.currency.toUpperCase() === "USD") return { min: f.amount, max: f.amount, note: base };
  let usd: UsdAmount | undefined;
  try {
    usd = fxRates ? convertToUsd(f.amount, f.currency, fxRates) : undefined;
  } catch {
    usd = undefined;
  }
  if (!usd?.converted) {
    return { min: f.amount, max: f.amount, note: `${base} (in ${f.currency}, not converted to USD: no exchange rate)` };
  }
  const c = usd.converted;
  return {
    min: usd.usd,
    max: usd.usd,
    note: `${base} (converted from ${c.from} at 1 ${c.from} = ${c.rate} USD, rate as of ${c.asOf})`,
    converted: c,
    flags: ["converted-currency"],
  };
}

/** n8n Cloud floor from a plan: price per month ÷ included executions, in the plan's currency. */
export function cloudFloorFromPlan(plan: CloudPlan): CloudFloor {
  return {
    amount: plan.pricePerMonth / plan.includedExecutions,
    currency: plan.currency,
    note: `n8n Cloud ${plan.label}: ${plan.pricePerMonth} ${plan.currency}/month (billed ${plan.billing}) ÷ ${plan.includedExecutions} executions`,
  };
}

/** Cloud floor for a named plan in a pricing table (default: bundled), or undefined if unknown. */
export function cloudFloorForPlan(planId: string, table?: PricingTable): CloudFloor | undefined {
  const plan = cloudPlans(table)[planId];
  return plan ? cloudFloorFromPlan(plan) : undefined;
}
