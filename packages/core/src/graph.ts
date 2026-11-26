// Author: Mugdha Vairagade
// Workflow graph construction: main edges, sub-node attachments, back-edge removal.
//
// Semantics (see also packages/core/README.md):
// - Sticky notes (`n8n-nodes-base.stickyNote`) are dropped: they never execute.
// - "main" connections define execution order and become `out` / `in` edges.
// - Every other connection type (ai_languageModel, ai_tool, ai_memory, ai_outputParser, ...)
//   goes SOURCE sub-node -> TARGET parent in n8n JSON. The source is recorded in
//   `attachments[target]` and takes no part in the execution order.
// - Back-edges are found with a depth-first search over main edges, started from
//   nodes with no incoming main edge (in workflow order), then from any node not yet
//   visited (cycles without an entry point). An edge to a node still on the DFS stack
//   is a back-edge; it is removed from `out` / `in` and recorded in `backEdges`, so the
//   remaining main graph is a DAG.
// - Disabled nodes stay in the graph (n8n passes data through them).

import type { GraphEdge, N8nNode, N8nWorkflow, WorkflowGraph } from "./types.js";

export const NODE_TYPES = {
  splitInBatches: "n8n-nodes-base.splitInBatches",
  if: "n8n-nodes-base.if",
  switch: "n8n-nodes-base.switch",
  executeWorkflow: "n8n-nodes-base.executeWorkflow",
  stickyNote: "n8n-nodes-base.stickyNote",
  merge: "n8n-nodes-base.merge",
  executeWorkflowTrigger: "n8n-nodes-base.executeWorkflowTrigger",
  manualTrigger: "n8n-nodes-base.manualTrigger",
} as const;

/**
 * Trigger node types that do not end in "Trigger" or that are listed for clarity.
 * Any type whose name ends with "trigger" (case-insensitive) is also a trigger.
 * `n8n-nodes-base.start` is the legacy start node (removed in n8n 2.0) used by
 * older manual and sub-workflows.
 */
export const TRIGGER_TYPES: readonly string[] = [
  "n8n-nodes-base.webhook",
  "n8n-nodes-base.formTrigger",
  NODE_TYPES.manualTrigger,
  "n8n-nodes-base.scheduleTrigger",
  NODE_TYPES.executeWorkflowTrigger,
  "@n8n/n8n-nodes-langchain.chatTrigger",
  "@n8n/n8n-nodes-langchain.mcpTrigger",
  "n8n-nodes-base.start",
];

/** True if a node of this type starts an execution (n8n runs one trigger per execution). */
export function isTriggerType(type: string): boolean {
  return TRIGGER_TYPES.includes(type) || type.toLowerCase().endsWith("trigger");
}

export function buildGraph(workflow: N8nWorkflow): WorkflowGraph {
  const nodes = new Map<string, N8nNode>();
  for (const n of workflow.nodes ?? []) {
    if (n.type === NODE_TYPES.stickyNote) continue;
    nodes.set(n.name, n);
  }

  const adj = new Map<string, GraphEdge[]>();
  const out = new Map<string, GraphEdge[]>();
  const inn = new Map<string, GraphEdge[]>();
  for (const name of nodes.keys()) {
    adj.set(name, []);
    out.set(name, []);
    inn.set(name, []);
  }

  const attachments = new Map<string, string[]>();
  const subNodes = new Set<string>();

  for (const [from, byType] of Object.entries(workflow.connections ?? {})) {
    if (!nodes.has(from) || !byType) continue;
    for (const [type, outputs] of Object.entries(byType)) {
      (outputs ?? []).forEach((targets, outputIndex) => {
        for (const t of targets ?? []) {
          if (!t || !nodes.has(t.node)) continue;
          if (type === "main") {
            adj.get(from)!.push({ from, to: t.node, outputIndex, type });
          } else {
            const list = attachments.get(t.node) ?? [];
            if (!list.includes(from)) list.push(from);
            attachments.set(t.node, list);
            subNodes.add(from);
          }
        }
      });
    }
  }

  // Iterative DFS (white = 0, on stack = 1, done = 2) to find back-edges.
  const color = new Map<string, number>();
  const back = new Set<GraphEdge>();
  const visit = (start: string): void => {
    const stack: Array<{ n: string; i: number }> = [{ n: start, i: 0 }];
    color.set(start, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const edges = adj.get(top.n)!;
      if (top.i < edges.length) {
        const e = edges[top.i++]!;
        const c = color.get(e.to) ?? 0;
        if (c === 1) back.add(e);
        else if (c === 0) {
          color.set(e.to, 1);
          stack.push({ n: e.to, i: 0 });
        }
      } else {
        color.set(top.n, 2);
        stack.pop();
      }
    }
  };
  const hasIncoming = new Set<string>();
  for (const edges of adj.values()) for (const e of edges) hasIncoming.add(e.to);
  for (const name of nodes.keys()) if (!hasIncoming.has(name) && !color.has(name)) visit(name);
  for (const name of nodes.keys()) if (!color.has(name)) visit(name);

  const backEdges: GraphEdge[] = [];
  for (const edges of adj.values()) {
    for (const e of edges) {
      if (back.has(e)) {
        backEdges.push(e);
        continue;
      }
      out.get(e.from)!.push(e);
      inn.get(e.to)!.push(e);
    }
  }

  const roots: string[] = [];
  for (const name of nodes.keys()) {
    if (inn.get(name)!.length === 0 && !isSubNode({ out, in: inn, subNodes }, name)) roots.push(name);
  }

  return { nodes, out, in: inn, attachments, roots, backEdges };
}

/** A node attached to a parent via a non-main connection and with no main edges of its own. */
function isSubNode(
  g: { out: Map<string, GraphEdge[]>; in: Map<string, GraphEdge[]>; subNodes: Set<string> },
  name: string,
): boolean {
  return g.subNodes.has(name) && (g.out.get(name)?.length ?? 0) === 0 && (g.in.get(name)?.length ?? 0) === 0;
}

/** Names of sub-nodes (attached via non-main connections, no main edges). */
export function subNodeNames(graph: WorkflowGraph): Set<string> {
  const subNodes = new Set<string>();
  for (const list of graph.attachments.values()) for (const s of list) subNodes.add(s);
  const result = new Set<string>();
  for (const s of subNodes) if (isSubNode({ out: graph.out, in: graph.in, subNodes }, s)) result.add(s);
  return result;
}

/** Kahn topological order over the DAG (`out` / `in`, back-edges excluded). Includes every node. */
export function topologicalOrder(graph: WorkflowGraph): string[] {
  const indeg = new Map<string, number>();
  for (const name of graph.nodes.keys()) indeg.set(name, graph.in.get(name)?.length ?? 0);
  const queue: string[] = [];
  for (const [name, d] of indeg) if (d === 0) queue.push(name);
  const order: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i]!;
    order.push(n);
    for (const e of graph.out.get(n) ?? []) {
      const d = indeg.get(e.to)! - 1;
      indeg.set(e.to, d);
      if (d === 0) queue.push(e.to);
    }
  }
  return order;
}
