// Author: Mugdha Vairagade
// Time metric (ms) for the estimator engine.
//
// Per node, for ONE run with ctx.items items:
//   1. Look up the floor entry with the 5-layer lookup (node name > workflow > user >
//      calibrated > default) under the node type; if nothing matches, use "*" and flag
//      "unknown-type".
//   2. Apply the entry rule: fixed, perItem (x items), or fromParam (Wait, Form,
//      HTTP Request built-ins, or a generic `param` x `unitMs`).
//   3. If node.retryOnFail: max = max x tries + waitBetweenTries x (tries - 1).
//      Retries never raise the min.
// Expressions in a parameter that matters give the expression fallback floor (the
// "*" entry unless settings.expressionFallback is set) and the flag
// "expression-unresolved". Sub-nodes add 0. Disabled nodes add 0.

import { isExpression, resolveLayered } from "@n8n-est/core";
import type { EvalContext, Flag, LayeredTable, Metric, N8nNode, NodeEvaluation, Source } from "@n8n-est/core";
import { DEFAULT_FLOORS, UNKNOWN_TYPE_KEY, toLayered } from "./floors.js";
import type { FloorEntry, FloorTable } from "./floors.js";

export interface TimeSettings {
  /** HTTP Request timeout when `options.timeout` is absent. ASSUMPTION: 300000 ms (5 min). */
  httpDefaultTimeoutMs: number;
  /** Used when retryOnFail is true and the field is absent (n8n UI defaults). */
  retryDefaults: { maxTries: number; waitBetweenTries: number };
  /** Floor for unresolved expressions. Default: the resolved "*" entry. */
  expressionFallback?: { minMs: number; maxMs: number };
}

export const DEFAULT_TIME_SETTINGS: Readonly<TimeSettings> = Object.freeze({
  httpDefaultTimeoutMs: 300_000,
  retryDefaults: Object.freeze({ maxTries: 3, waitBetweenTries: 1000 }),
});

export interface TimeMetricOptions {
  table?: LayeredTable<FloorEntry> | FloorTable;
  settings?: Partial<TimeSettings>;
}

export const TIME_NODE_TYPES = {
  wait: "n8n-nodes-base.wait",
  form: "n8n-nodes-base.form",
  httpRequest: "n8n-nodes-base.httpRequest",
} as const;

/**
 * Nodes with a "Send and Wait for Response" operation (`operation: "sendAndWait"`): they send a message
 * and pause the execution until a person responds. Checked in the n8n source at tag n8n@3.5.5: Gmail,
 * Send Email, Slack, Telegram, Discord, Google Chat, Microsoft Teams, Microsoft Outlook and WhatsApp
 * Business Cloud all use the same operation value. The Chat node is handled separately.
 * https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.chat#waiting-for-a-response
 */
export const SEND_AND_WAIT_TYPES: readonly string[] = Object.freeze(
  ["gmail", "emailSend", "slack", "telegram", "discord", "googleChat", "microsoftTeams", "microsoftOutlook", "whatsApp"].map(
    (s) => `n8n-nodes-base.${s}`,
  ),
);

/** The Chat node (was "Respond to Chat"). v1: boolean `waitUserReply` (default true). v1.1+: `operation`. */
export const CHAT_NODE_TYPE = "@n8n/n8n-nodes-langchain.chat";

/** True when this node sends a message and then waits for a person (human-in-the-loop). */
export function isSendAndWait(node: N8nNode): boolean {
  const p = node.parameters ?? {};
  if (node.type === CHAT_NODE_TYPE) {
    if ((node.typeVersion ?? 1.3) < 1.1) return p.waitUserReply !== false;
    return p.operation === "sendAndWait";
  }
  return SEND_AND_WAIT_TYPES.includes(node.type) && p.operation === "sendAndWait";
}

/** Wait / limit units, n8n Wait node `unit` / `resumeUnit` options. */
export const UNIT_MS: Readonly<Record<string, number>> = Object.freeze({
  seconds: 1000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
});

interface Partial1 {
  min: number;
  max: number;
  flags: Flag[];
  note?: string;
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "" && !isExpression(v)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function getPath(obj: Record<string, unknown>, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** amount x unit in ms, or "expr" if either is an expression, or undefined if invalid. */
function duration(amount: unknown, unit: unknown): number | "expr" | undefined {
  if (isExpression(amount) || isExpression(unit)) return "expr";
  const a = toNumber(amount);
  const u = typeof unit === "string" ? UNIT_MS[unit] : undefined;
  if (a === undefined || u === undefined || a < 0) return undefined;
  return a * u;
}

export function createTimeMetric(opts: TimeMetricOptions = {}): Metric {
  const table = toLayered(opts.table ?? DEFAULT_FLOORS);
  const settings: TimeSettings = {
    ...DEFAULT_TIME_SETTINGS,
    ...opts.settings,
    retryDefaults: { ...DEFAULT_TIME_SETTINGS.retryDefaults, ...opts.settings?.retryDefaults },
  };

  const star = (nodeName: string): FloorEntry =>
    resolveLayered(table, nodeName, UNKNOWN_TYPE_KEY)?.value ?? DEFAULT_FLOORS[UNKNOWN_TYPE_KEY]!;

  const fallback = (node: N8nNode, note: string, extra: Flag[] = []): Partial1 => {
    const f = settings.expressionFallback ?? star(node.name);
    return { min: f.minMs, max: f.maxMs, flags: ["expression-unresolved", ...extra], note };
  };

  /** Waits on a person: min 0, max Infinity unless a literal limitWaitTime bounds it. */
  const humanInTheLoop = (p: Record<string, unknown>): Partial1 => {
    const r: Partial1 = { min: 0, max: Infinity, flags: ["human-in-the-loop"], note: "waits for a person" };
    if (isExpression(p.limitWaitTime)) {
      r.flags.push("expression-unresolved");
      r.note = "waits for a person; limitWaitTime is an expression";
      return r;
    }
    if (p.limitWaitTime !== true) return r;
    const limitType = p.limitType ?? "afterTimeInterval";
    if (isExpression(limitType)) {
      r.flags.push("expression-unresolved");
      return r;
    }
    if (limitType !== "afterTimeInterval") {
      r.note = "waits for a person; limited to a date that is not resolved statically";
      return r;
    }
    const d = duration(p.resumeAmount ?? 1, p.resumeUnit ?? "hours");
    if (d === "expr") {
      r.flags.push("expression-unresolved");
      r.note = "waits for a person; wait limit is an expression";
    } else if (d !== undefined) {
      r.max = d;
      r.note = `waits for a person, at most ${d} ms (limitWaitTime)`;
    }
    return r;
  };

  const wait = (node: N8nNode): Partial1 => {
    const p = node.parameters ?? {};
    const v1 = (node.typeVersion ?? 1) < 1.1;
    const resume = p.resume ?? "timeInterval";
    if (isExpression(resume)) return fallback(node, "Wait resume mode is an expression");
    switch (resume) {
      case "timeInterval": {
        // Omitted parameters take the typeVersion default: v1 = 1 hour, v1.1+ = 5 seconds.
        const d = duration(p.amount ?? (v1 ? 1 : 5), p.unit ?? (v1 ? "hours" : "seconds"));
        if (d === "expr") return fallback(node, "Wait amount or unit is an expression");
        if (d === undefined) return fallback(node, "Wait amount or unit is not valid");
        return { min: d, max: d, flags: [], note: "exact Wait duration" };
      }
      case "specificTime":
        return fallback(node, "Wait until a specific time: not resolved statically");
      case "webhook":
      case "form":
        return humanInTheLoop(p);
      default:
        return fallback(node, `unknown Wait resume mode "${String(resume)}"`);
    }
  };

  const form = (node: N8nNode, entry: FloorEntry): Partial1 => {
    const p = node.parameters ?? {};
    const op = p.operation ?? "page";
    if (op === "completion") return { min: entry.minMs, max: entry.maxMs, flags: [] };
    const r = humanInTheLoop(p);
    if (isExpression(op) && !r.flags.includes("expression-unresolved")) r.flags.push("expression-unresolved");
    return r;
  };

  const http = (node: N8nNode, entry: FloorEntry): Partial1 => {
    const raw = (node.parameters?.options as Record<string, unknown> | undefined)?.timeout;
    const flags: Flag[] = [];
    let timeout = settings.httpDefaultTimeoutMs;
    let note = `timeout ${timeout} ms (default, assumed)`;
    if (isExpression(raw)) {
      flags.push("expression-unresolved");
      note = `timeout is an expression; default ${timeout} ms used`;
    } else if (raw !== undefined) {
      const n = toNumber(raw);
      if (n !== undefined && n > 0) {
        timeout = n;
        note = `timeout ${timeout} ms`;
      }
    }
    return { min: entry.minMs, max: Math.max(entry.minMs, timeout), flags, note };
  };

  const fromParam = (node: N8nNode, entry: FloorEntry): Partial1 => {
    if (node.type === TIME_NODE_TYPES.wait) return wait(node);
    if (node.type === TIME_NODE_TYPES.form) return form(node, entry);
    if (node.type === TIME_NODE_TYPES.httpRequest) return http(node, entry);
    if (entry.param) {
      const v = getPath(node.parameters ?? {}, entry.param);
      if (isExpression(v)) return fallback(node, `${entry.param} is an expression`);
      const n = toNumber(v);
      if (n !== undefined && n >= 0) {
        const ms = n * (entry.unitMs ?? 1);
        return { min: ms, max: ms, flags: [] };
      }
    }
    return { min: entry.minMs, max: entry.maxMs, flags: [] };
  };

  const applyRetries = (node: N8nNode, r: Partial1): void => {
    if (node.retryOnFail !== true) return;
    const tries = Math.max(1, Math.floor(toNumber(node.maxTries) ?? settings.retryDefaults.maxTries));
    const between = Math.max(0, toNumber(node.waitBetweenTries) ?? settings.retryDefaults.waitBetweenTries);
    if (tries <= 1) return;
    r.max = r.max * tries + between * (tries - 1);
    const t = `retries: ${tries} tries, ${between} ms between`;
    r.note = r.note ? `${r.note}; ${t}` : t;
  };

  const isSubNode = (node: N8nNode, ctx: EvalContext): boolean => {
    for (const list of ctx.graph.attachments.values()) if (list.includes(node.name)) return true;
    return false;
  };

  return {
    id: "time",
    unit: "ms",
    evaluate(node: N8nNode, ctx: EvalContext): NodeEvaluation {
      if (node.disabled) return { min: 0, max: 0, flags: ["disabled"] };
      if (isSubNode(node, ctx)) return { min: 0, max: 0, flags: [], rule: "subNode", note: "part of its parent" };

      let resolved = resolveLayered(table, node.name, node.type);
      let unknown = false;
      if (!resolved) {
        unknown = true;
        resolved = resolveLayered(table, node.name, UNKNOWN_TYPE_KEY) ?? {
          value: DEFAULT_FLOORS[UNKNOWN_TYPE_KEY]!,
          source: "default" as Source,
          key: UNKNOWN_TYPE_KEY,
        };
      }
      const entry = resolved.value;
      let r: Partial1;
      if (resolved.source === "default" && isSendAndWait(node)) {
        // Unbounded max. The node's own "Limit Wait Time" option (options.limitWaitTime) is not read.
        r = humanInTheLoop({});
        r.note = "sends a message and waits for a person (send and wait)";
      } else {
        switch (entry.rule) {
          case "perItem":
            r = { min: entry.minMs * ctx.items.min, max: entry.maxMs * ctx.items.max, flags: [] };
            break;
          case "fromParam":
            r = fromParam(node, entry);
            break;
          default:
            r = { min: entry.minMs, max: entry.maxMs, flags: [] };
        }
      }
      if (unknown) r.flags.unshift("unknown-type");
      applyRetries(node, r);
      const ev: NodeEvaluation = {
        min: r.min,
        max: Math.max(r.min, r.max),
        flags: r.flags,
        rule: entry.rule,
        source: resolved.source,
        key: unknown ? UNKNOWN_TYPE_KEY : node.type,
      };
      const note = r.note ?? entry.note;
      if (note !== undefined) ev.note = note;
      return ev;
    },
  };
}
