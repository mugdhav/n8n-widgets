// Author: Mugdha Vairagade
// Metric-agnostic estimator: evaluates every node with each metric, multiplies by
// loop runs, and aggregates along the workflow DAG into min / max and paths.
//
// ===================================================================================
// SEMANTICS (kept in sync with packages/core/README.md)
// ===================================================================================
// Node value
//   value = metric.evaluate(node) (0 if `excluded`) + sub-workflow contribution
//   total = value * runs            (0 * Infinity is defined as 0, never NaN)
//   Disabled nodes are not evaluated: value 0, flag "disabled". They stay on paths.
//   Sub-nodes (attached via ai_* connections) are not evaluated or counted on their
//   own; the parent's metric sees them as `ctx.attachments`.
//
// Path aggregation: backward dynamic programming over the DAG ("remaining time
// from node n", R(n)), so the result is a longest / shortest *path*, not a sum of
// all nodes.
//   Plain node (incl. Merge): R(n) = total(n) + max over all main successors R(s).
//     Fan-out (one output wired to several nodes, or several outputs of a
//     non-branching node) is parallel: min and max both take the max of branches.
//     A Merge waits for all its inputs, which the longest path already models.
//   IF / Switch / any node with onError "continueErrorOutput" (exclusive outputs):
//     max: R(n) = total.max + max over all successors.
//     min: R(n) = total.min + min over OUTPUT INDICES i of (max over targets of i).
//          An output with no connection is a branch of length 0 (execution ends).
//          IF has 2 outputs; Switch has max(wired outputs, rules + fallback,
//          numberOutputs) outputs. onError "continueErrorOutput" adds one error
//          output after the normal ones (a plain node: success = 0, error = 1), so
//          min takes the shorter of success / error and max the longer.
//   Loop Over Items (splitInBatches v3, loop output = index 1, done = index 0):
//     R(n) = total(n) + R(loop branch) + R(done branch)  (sequential, not parallel).
//     splitInBatches v1/v2 has one output and is treated as a plain node.
//   Workflow with trigger roots (isTriggerType): triggers are ALTERNATIVE starts
//     (n8n runs one per execution): min = min over triggers of R_min, max = max
//     over triggers of R_max. Nodes no trigger reaches get the note "not connected
//     to a trigger" and are left out of totals, items, unknownNodes and incomplete.
//     In a sub-workflow (depth > 0) only executeWorkflowTrigger / start roots count
//     when present. If any remaining trigger is not a manualTrigger, the manualTrigger
//     roots are dropped too: nodes only they reach are left out the same way, with
//     the note "manual-only chain (editor runs only)". Only manual triggers -> they
//     count as before. Without any trigger: min = max over roots of R_min, max = max
//     over roots of R_max (every root is a parallel start). Then metric.perRun is
//     added once.
//
// Items (ctx.items, always >= 1)
//   Root: pinData[root].length, else options.assumedItems ?? 1 (assumed).
//   Node output: pinData[node].length if pinned, else its input items.
//   Node input: min / max over incoming edges. Merge in append mode (mode
//   "append" or missing; default in v1-v3): max = SUM of inputs, min = max of inputs.
//   splitInBatches loop output carries min(batchSize, items) per iteration.
//   executeOnce nodes see 1 item.
//
// Loops
//   Back-edges are removed by buildGraph(). For a back-edge B -> S where S is a
//   splitInBatches node, the body is every node reachable from S's loop output that
//   can reach B. Body nodes run `iterations` times, multiplied across nested loops:
//     iterations = ceil(itemsInto(S) / batchSize)
//   batchSize: parameters.batchSize; default 1 for typeVersion >= 3 and 10 for v1/v2
//   (n8n source: packages/nodes-base/nodes/SplitInBatches/v3/SplitInBatchesV3.node.ts
//   `default: 1`; v1 / v2 descriptions `default: 10`). An expression batch size gives
//   iterations min 1 / max items, plus flag "expression-unresolved" on S.
//   If the items into S are assumed (no pinned data upstream), body nodes get
//   flag "assumed-items". S itself is not multiplied. Other back-edges (e.g. IF
//   wired back to an earlier node) are removed and their body counts once.
//
// Sub-workflows (n8n-nodes-base.executeWorkflow)
//   Target id: parameters.workflowId as a string or resource locator { value }.
//   parameters.source === "parameter" parses parameters.workflowJson instead.
//   The resolved workflow is estimated recursively with the same metrics; its
//   path min / max (without its perRun) is added to the node's value, multiplied by
//   items when parameters.mode === "each". A child's `incomplete` propagates.
//   If a counted child node carries "cycle" or "subworkflow-unresolved" (also lifted
//   from deeper levels), the calling node gets that flag too, so it is listed in
//   this level's unknownNodes. Other child unknownNodes are not passed up.
//   options.waitForSubWorkflow === false (or top-level waitForSubWorkflow === false):
//   fire-and-forget, the child is not added; note "sub-workflow not awaited".
//   Id already on the call stack -> flag "cycle" (contributes 0).
//   Depth > maxDepth (default 5), missing resolver, expression id or unresolvable
//   target -> flag "subworkflow-unresolved" (contributes 0).
//
// Unknown nodes: a node with any of "unknown-type", "unknown-price",
//   "expression-unresolved", "unknown-host", "subworkflow-unresolved", "cycle" is
//   listed in unknownNodes. `excluded` evaluations contribute 0 and set `incomplete`.
//   `incomplete: true` evaluations keep their value but set `incomplete` and list the
//   node in unknownNodes (e.g. an unpriced tool on a priced AI Agent).
//
// Retries are not handled here; metrics read retryOnFail / maxTries themselves.
// ===================================================================================

import { isExpression } from "./expression.js";
import { NODE_TYPES, buildGraph, isTriggerType, subNodeNames, topologicalOrder } from "./graph.js";
import type {
  EstimateOptions,
  EstimateResult,
  Flag,
  GraphEdge,
  Metric,
  MetricResult,
  N8nNode,
  N8nWorkflow,
  NodeResult,
  WorkflowGraph,
} from "./types.js";

export const UNKNOWN_FLAGS: readonly Flag[] = [
  "unknown-type",
  "unknown-price",
  "expression-unresolved",
  "unknown-host",
  "subworkflow-unresolved",
  "cycle",
];

/** Child flags copied onto the calling Execute Workflow node. */
const LIFTED_FLAGS: readonly Flag[] = ["cycle", "subworkflow-unresolved"];

const DEFAULT_MAX_DEPTH = 5;

interface Range {
  min: number;
  max: number;
}
interface Items extends Range {
  assumed: boolean;
}
interface LoopInfo {
  loopIndex: number;
  body: Set<string>;
}
interface CallCtx {
  depth: number;
  stack: string[];
}
interface Internal {
  result: EstimateResult;
  /** Path min / max per metric id, without perRun. */
  path: Record<string, Range>;
}

/** Multiply without producing NaN for 0 * Infinity. */
function mul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : a * b;
}

export function estimate(
  workflow: N8nWorkflow,
  metrics: Metric[],
  options: EstimateOptions = {},
): EstimateResult {
  return estimateInternal(workflow, metrics, options, {
    depth: 0,
    stack: workflow.id ? [workflow.id] : [],
  }).result;
}

function continuesOnErrorOutput(node: N8nNode): boolean {
  return node.onError === "continueErrorOutput";
}

/** Nodes whose outputs are alternatives: IF, Switch, and error-output nodes (success vs error). */
function isBranching(node: N8nNode): boolean {
  if (node.type === NODE_TYPES.if || node.type === NODE_TYPES.switch) return true;
  return continuesOnErrorOutput(node) && !isLoopV3(node);
}

function isLoopV3(node: N8nNode): boolean {
  return node.type === NODE_TYPES.splitInBatches && (node.typeVersion ?? 1) >= 3;
}

function declaredOutputs(node: N8nNode): number {
  // continueErrorOutput appends one error output after the normal outputs.
  const errorOut = continuesOnErrorOutput(node) ? 1 : 0;
  if (node.type === NODE_TYPES.if) return 2 + errorOut;
  if (node.type !== NODE_TYPES.switch) return 1 + errorOut;
  const p = node.parameters ?? {};
  let n = 0;
  const rules = (p.rules as { values?: unknown[]; rules?: unknown[] } | undefined) ?? undefined;
  const list = rules?.values ?? rules?.rules;
  if (Array.isArray(list)) n = list.length;
  const opts = p.options as { fallbackOutput?: unknown } | undefined;
  if (opts?.fallbackOutput === "extra") n += 1;
  if (typeof p.numberOutputs === "number") n = Math.max(n, p.numberOutputs);
  return n + errorOut;
}

/**
 * Merge in append mode outputs the items of every input one after another.
 * `mode` defaults to "append" in every Merge version (n8n source
 * packages/nodes-base/nodes/Merge/v1/MergeV1.node.ts, v2/MergeV2.node.ts and
 * v3/actions/mode/index.ts all declare `default: 'append'`), so a missing mode is append.
 */
function isMergeAppend(node: N8nNode): boolean {
  if (node.type !== NODE_TYPES.merge) return false;
  const mode = node.parameters?.mode;
  return mode === undefined || mode === "append";
}

/**
 * "Wait For Sub-Workflow Completion" (default on). n8n source
 * packages/nodes-base/nodes/ExecuteWorkflow/ExecuteWorkflow/ExecuteWorkflow.node.ts
 * declares it as `options.waitForSubWorkflow` (boolean, default true, versions 1-1.4);
 * docs: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.executeworkflow
 * ("Node options"). A top-level `waitForSubWorkflow` is accepted too, in case of
 * version differences.
 */
function awaitsSubworkflow(node: N8nNode): boolean {
  const p = node.parameters ?? {};
  const opts = p.options as { waitForSubWorkflow?: unknown } | undefined;
  return opts?.waitForSubWorkflow !== false && p.waitForSubWorkflow !== false;
}

function batchSizeOf(node: N8nNode): number | undefined {
  const v = node.parameters?.batchSize;
  if (v === undefined) return (node.typeVersion ?? 1) >= 3 ? 1 : 10;
  const n = typeof v === "number" ? v : typeof v === "string" && !isExpression(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : undefined;
}

function findLoops(graph: WorkflowGraph): Map<string, LoopInfo> {
  const loops = new Map<string, LoopInfo>();
  for (const be of graph.backEdges) {
    const s = graph.nodes.get(be.to);
    if (!s || s.type !== NODE_TYPES.splitInBatches || be.from === be.to) continue;
    const loopIndex = (s.typeVersion ?? 1) >= 3 ? 1 : 0;
    const fwd = new Set<string>();
    const q = (graph.out.get(s.name) ?? []).filter((e) => e.outputIndex === loopIndex).map((e) => e.to);
    while (q.length > 0) {
      const n = q.pop()!;
      if (fwd.has(n) || n === s.name) continue;
      fwd.add(n);
      for (const e of graph.out.get(n) ?? []) q.push(e.to);
    }
    const bwd = new Set<string>();
    const q2 = [be.from];
    while (q2.length > 0) {
      const n = q2.pop()!;
      if (bwd.has(n) || n === s.name) continue;
      bwd.add(n);
      for (const e of graph.in.get(n) ?? []) q2.push(e.from);
      // Follow other back-edges too, so a nested loop's body belongs to the outer body.
      for (const e of graph.backEdges) if (e.to === n) q2.push(e.from);
    }
    const info = loops.get(s.name) ?? { loopIndex, body: new Set<string>() };
    for (const n of fwd) if (bwd.has(n)) info.body.add(n);
    loops.set(s.name, info);
  }
  return loops;
}

type SubOutcome =
  | { kind: "ok"; internal: Internal }
  | { kind: "flag"; flag: Flag; note: string }
  | { kind: "notAwaited" }
  | { kind: "none" };

function subworkflowTarget(node: N8nNode): { id: string; workflow?: N8nWorkflow } | undefined {
  const p = node.parameters ?? {};
  if (p.source === "parameter") {
    const json = p.workflowJson;
    if (typeof json !== "string" || isExpression(json)) return undefined;
    try {
      const wf = JSON.parse(json) as N8nWorkflow;
      if (!wf || !Array.isArray(wf.nodes)) return undefined;
      return { id: wf.id ?? `inline:${node.name}`, workflow: { ...wf, connections: wf.connections ?? {} } };
    } catch {
      return undefined;
    }
  }
  if (p.source !== undefined && p.source !== "database") return undefined;
  let v: unknown = p.workflowId;
  if (v && typeof v === "object" && "value" in v) v = (v as { value: unknown }).value;
  if (typeof v === "number") v = String(v);
  if (typeof v !== "string") return undefined;
  let id: string = v;
  if (id.startsWith("=") && !id.includes("{{")) id = id.slice(1);
  if (id === "" || isExpression(id)) return undefined;
  return { id };
}

function resolveSub(
  node: N8nNode,
  metrics: Metric[],
  options: EstimateOptions,
  call: CallCtx,
): SubOutcome {
  if (node.type !== NODE_TYPES.executeWorkflow || node.disabled) return { kind: "none" };
  if (!awaitsSubworkflow(node)) return { kind: "notAwaited" };
  const target = subworkflowTarget(node);
  if (!target) return { kind: "flag", flag: "subworkflow-unresolved", note: "sub-workflow target not static" };
  if (call.stack.includes(target.id)) {
    return { kind: "flag", flag: "cycle", note: `sub-workflow cycle: ${[...call.stack, target.id].join(" -> ")}` };
  }
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (call.depth + 1 > maxDepth) {
    return { kind: "flag", flag: "subworkflow-unresolved", note: `max sub-workflow depth ${maxDepth} reached` };
  }
  const wf = target.workflow ?? options.resolveSubworkflow?.(target.id);
  if (!wf) return { kind: "flag", flag: "subworkflow-unresolved", note: `sub-workflow ${target.id} not available` };
  return {
    kind: "ok",
    internal: estimateInternal(wf, metrics, options, { depth: call.depth + 1, stack: [...call.stack, target.id] }),
  };
}

function estimateInternal(
  workflow: N8nWorkflow,
  metrics: Metric[],
  options: EstimateOptions,
  call: CallCtx,
): Internal {
  const graph = buildGraph(workflow);
  const subs = subNodeNames(graph);
  const order = topologicalOrder(graph).filter((n) => !subs.has(n));
  const loops = findLoops(graph);
  const assumedDefault = Math.max(1, options.assumedItems ?? 1);
  const pin = (name: string): number | undefined => {
    const d = workflow.pinData?.[name];
    return Array.isArray(d) ? d.length : undefined;
  };

  /* ---- triggers: alternative starts ---- */
  // n8n runs one trigger per execution. When the workflow is called as a
  // sub-workflow, only its Execute Workflow Trigger (or legacy Start) runs.
  const roots = graph.roots.filter((r) => !subs.has(r));
  let triggers = roots.filter((r) => isTriggerType(graph.nodes.get(r)!.type));
  if (call.depth > 0) {
    const entry = triggers.filter((r) => {
      const t = graph.nodes.get(r)!.type;
      return t === NODE_TYPES.executeWorkflowTrigger || t === "n8n-nodes-base.start";
    });
    if (entry.length > 0) triggers = entry;
  }
  // A manual trigger only runs from the editor. When a production trigger exists,
  // manual-only chains (one-off setup, tests) are left out of the totals.
  const isManual = (r: string): boolean => graph.nodes.get(r)!.type === NODE_TYPES.manualTrigger;
  if (triggers.some((r) => !isManual(r))) triggers = triggers.filter((r) => !isManual(r));
  const hasTriggers = triggers.length > 0;
  /** Nodes reachable from an active trigger (all nodes when there is no trigger). */
  const reachable = new Set<string>(hasTriggers ? [] : order);
  if (hasTriggers) {
    const q = [...triggers];
    while (q.length > 0) {
      const n = q.pop()!;
      if (reachable.has(n)) continue;
      reachable.add(n);
      for (const e of graph.out.get(n) ?? []) q.push(e.to);
    }
  }
  /** Unreached nodes that a dropped manual trigger reaches (note differs). */
  const manualOnly = new Set<string>();
  {
    const q = roots.filter((r) => isManual(r) && !reachable.has(r));
    while (q.length > 0) {
      const n = q.pop()!;
      if (manualOnly.has(n) || reachable.has(n)) continue;
      manualOnly.add(n);
      for (const e of graph.out.get(n) ?? []) q.push(e.to);
    }
  }

  /* ---- items and runs (metric independent) ---- */
  const itemsIn = new Map<string, Items>();
  const itemsOut = new Map<string, Items>();
  const batchOut = new Map<string, Items>();
  const runs = new Map<string, Range>();
  const assumedLoop = new Set<string>();
  const loopFlags = new Map<string, Flag[]>();
  for (const n of order) runs.set(n, { min: 1, max: 1 });

  const edgeItems = (e: GraphEdge): Items => {
    const loop = loops.get(e.from);
    if (loop && e.outputIndex === loop.loopIndex) return batchOut.get(e.from)!;
    return itemsOut.get(e.from) ?? { min: 1, max: 1, assumed: false };
  };

  for (const n of order) {
    const node = graph.nodes.get(n)!;
    // Edges from nodes no trigger reaches never carry items.
    const inEdges = (graph.in.get(n) ?? []).filter((e) => !reachable.has(n) || reachable.has(e.from));
    let items: Items;
    if (inEdges.length === 0) {
      const p = pin(n);
      items = p !== undefined ? { min: p, max: p, assumed: false } : { min: assumedDefault, max: assumedDefault, assumed: true };
    } else if (isMergeAppend(node)) {
      // Append outputs every input's items: max = sum of inputs, min = largest input.
      items = { min: 0, max: 0, assumed: false };
      for (const e of inEdges) {
        const ei = edgeItems(e);
        items.min = Math.max(items.min, ei.min);
        items.max += ei.max;
        items.assumed ||= ei.assumed;
      }
    } else {
      items = { min: Infinity, max: 0, assumed: false };
      for (const e of inEdges) {
        const ei = edgeItems(e);
        items.min = Math.min(items.min, ei.min);
        items.max = Math.max(items.max, ei.max);
        items.assumed ||= ei.assumed;
      }
    }
    items.min = Math.max(1, items.min);
    items.max = Math.max(items.min, items.max);
    if (node.executeOnce) items = { min: 1, max: 1, assumed: false };
    itemsIn.set(n, items);
    const p = pin(n);
    itemsOut.set(n, p !== undefined ? { min: Math.max(1, p), max: Math.max(1, p), assumed: false } : items);

    const loop = loops.get(n);
    if (loop) {
      const bs = batchSizeOf(node);
      let it: Range;
      if (bs === undefined) {
        it = { min: 1, max: items.max };
        batchOut.set(n, { min: 1, max: items.max, assumed: items.assumed });
        loopFlags.set(n, ["expression-unresolved"]);
      } else {
        it = { min: Math.ceil(items.min / bs), max: Math.ceil(items.max / bs) };
        batchOut.set(n, { min: Math.min(bs, items.min), max: Math.min(bs, items.max), assumed: items.assumed });
      }
      for (const b of loop.body) {
        const r = runs.get(b);
        if (!r) continue;
        runs.set(b, { min: r.min * it.min, max: r.max * it.max });
        if (items.assumed) assumedLoop.add(b);
      }
    }
  }

  /* ---- sub-workflows (computed once for all metrics) ---- */
  const subOutcomes = new Map<string, SubOutcome>();
  for (const n of order) subOutcomes.set(n, resolveSub(graph.nodes.get(n)!, metrics, options, call));

  const result: EstimateResult = {};
  const path: Record<string, Range> = {};

  for (const metric of metrics) {
    const perNode: Record<string, NodeResult> = {};
    const unknownNodes: string[] = [];
    let incomplete = false;

    for (const n of order) {
      const node = graph.nodes.get(n)!;
      const items = itemsIn.get(n)!;
      const r = runs.get(n)!;
      const ev = node.disabled
        ? { min: 0, max: 0, flags: ["disabled"] as Flag[] }
        : metric.evaluate(node, {
            workflow,
            graph,
            items: { min: items.min, max: items.max },
            attachments: (graph.attachments.get(n) ?? [])
              .map((s) => graph.nodes.get(s))
              .filter((s): s is N8nNode => s !== undefined),
            options,
          });
      const flags: Flag[] = [...(ev.flags ?? [])];
      const addFlag = (f: Flag): void => {
        if (!flags.includes(f)) flags.push(f);
      };
      if (assumedLoop.has(n)) addFlag("assumed-items");
      for (const f of loopFlags.get(n) ?? []) addFlag(f);

      let subMin = 0;
      let subMax = 0;
      let note = ev.note;
      const sub = subOutcomes.get(n)!;
      if (sub.kind === "flag") {
        addFlag(sub.flag);
        note = note ? `${note}; ${sub.note}` : sub.note;
      } else if (sub.kind === "notAwaited") {
        note = note ? `${note}; sub-workflow not awaited` : "sub-workflow not awaited";
      } else if (sub.kind === "ok") {
        const childPath = sub.internal.path[metric.id];
        const child = sub.internal.result[metric.id];
        if (childPath) {
          const each = node.parameters?.mode === "each";
          subMin = each ? mul(childPath.min, items.min) : childPath.min;
          subMax = each ? mul(childPath.max, items.max) : childPath.max;
        }
        if (child?.incomplete && reachable.has(n)) incomplete = true;
        // Lift a cycle / unresolved call inside the child onto this calling node.
        for (const f of LIFTED_FLAGS) {
          const at = (child?.unknownNodes ?? []).filter((c) => child!.perNode[c]?.flags.includes(f));
          if (at.length === 0) continue;
          addFlag(f);
          const msg = `${f} inside sub-workflow at ${at.join(", ")}`;
          note = note ? `${note}; ${msg}` : msg;
        }
      }
      if (!reachable.has(n)) {
        const why = manualOnly.has(n) ? "manual-only chain (editor runs only)" : "not connected to a trigger";
        note = note ? `${note}; ${why}` : why;
      }

      if ((ev.excluded || ev.incomplete) && reachable.has(n)) incomplete = true;
      const ownMin = ev.excluded ? 0 : ev.min;
      const ownMax = ev.excluded ? 0 : ev.max;
      const value = { min: ownMin + subMin, max: ownMax + subMax };
      const total = { min: mul(value.min, r.min), max: mul(value.max, r.max) };
      if (reachable.has(n) && (ev.incomplete || flags.some((f) => UNKNOWN_FLAGS.includes(f)))) unknownNodes.push(n);

      const nr: NodeResult = {
        ...ev,
        min: ev.min + subMin,
        max: ev.max + subMax,
        flags,
        name: n,
        type: node.type,
        runs: { ...r },
        total,
      };
      if (note !== undefined) nr.note = note;
      perNode[n] = nr;
    }

    /* ---- backward DP: R(n) = remaining min / max from n ---- */
    const rMin = new Map<string, number>();
    const rMax = new Map<string, number>();
    const nextMin = new Map<string, string[]>();
    const nextMax = new Map<string, string[]>();
    const best = (targets: string[], R: Map<string, number>): { val: number; name?: string } => {
      let val = 0;
      let name: string | undefined;
      for (const t of targets) {
        const v = R.get(t) ?? 0;
        if (name === undefined || v > val) {
          val = v;
          name = t;
        }
      }
      return name === undefined ? { val: 0 } : { val, name };
    };
    const names = (xs: Array<string | undefined>): string[] => xs.filter((x): x is string => x !== undefined);

    for (let i = order.length - 1; i >= 0; i--) {
      const n = order[i]!;
      const node = graph.nodes.get(n)!;
      const t = perNode[n]!.total;
      const outs = graph.out.get(n) ?? [];
      const all = outs.map((e) => e.to);
      if (isBranching(node)) {
        const bMax = best(all, rMax);
        rMax.set(n, t.max + bMax.val);
        nextMax.set(n, names([bMax.name]));
        const groups = new Map<number, string[]>();
        for (const e of outs) groups.set(e.outputIndex, [...(groups.get(e.outputIndex) ?? []), e.to]);
        const count = Math.max(declaredOutputs(node), ...[...groups.keys()].map((k) => k + 1), 1);
        let chosen: { val: number; name?: string } | undefined;
        for (let k = 0; k < count; k++) {
          const b = best(groups.get(k) ?? [], rMin);
          if (!chosen || b.val < chosen.val) chosen = b;
        }
        rMin.set(n, t.min + (chosen?.val ?? 0));
        nextMin.set(n, names([chosen?.name]));
      } else if (isLoopV3(node) && loops.has(n)) {
        const loopT = outs.filter((e) => e.outputIndex === 1).map((e) => e.to);
        const doneT = outs.filter((e) => e.outputIndex !== 1).map((e) => e.to);
        const lMax = best(loopT, rMax);
        const dMax = best(doneT, rMax);
        const lMin = best(loopT, rMin);
        const dMin = best(doneT, rMin);
        rMax.set(n, t.max + lMax.val + dMax.val);
        rMin.set(n, t.min + lMin.val + dMin.val);
        nextMax.set(n, names([lMax.name, dMax.name]));
        nextMin.set(n, names([lMin.name, dMin.name]));
      } else {
        const bMax = best(all, rMax);
        const bMin = best(all, rMin);
        rMax.set(n, t.max + bMax.val);
        rMin.set(n, t.min + bMin.val);
        nextMax.set(n, names([bMax.name]));
        nextMin.set(n, names([bMin.name]));
      }
    }

    // Triggers are alternatives: max = longest trigger chain, min = shortest one.
    // Without a trigger every root is a parallel start (max over roots for both).
    const lowest = (targets: string[], R: Map<string, number>): { val: number; name?: string } => {
      let val = 0;
      let name: string | undefined;
      for (const t of targets) {
        const v = R.get(t) ?? 0;
        if (name === undefined || v < val) {
          val = v;
          name = t;
        }
      }
      return name === undefined ? { val: 0 } : { val, name };
    };
    const rootMax = best(hasTriggers ? triggers : roots, rMax);
    const rootMin = hasTriggers ? lowest(triggers, rMin) : best(roots, rMin);
    const walk = (start: string | undefined, next: Map<string, string[]>): string[] => {
      const seen = new Set<string>();
      const outPath: string[] = [];
      const stack = start === undefined ? [] : [start];
      while (stack.length > 0) {
        const n = stack.pop()!;
        if (seen.has(n)) continue;
        seen.add(n);
        outPath.push(n);
        const nx = next.get(n) ?? [];
        for (let k = nx.length - 1; k >= 0; k--) stack.push(nx[k]!);
      }
      return outPath;
    };

    const pr = metric.perRun?.(workflow, options);
    path[metric.id] = { min: rootMin.val, max: rootMax.val };
    const mr: MetricResult = {
      metric: metric.id,
      unit: metric.unit,
      min: rootMin.val + (pr?.min ?? 0),
      max: rootMax.val + (pr?.max ?? 0),
      criticalPath: walk(rootMax.name, nextMax),
      minPath: walk(rootMin.name, nextMin),
      perNode,
      unknownNodes,
      incomplete,
    };
    if (pr) mr.perRun = pr;
    result[metric.id] = mr;
  }

  return { result, path };
}
