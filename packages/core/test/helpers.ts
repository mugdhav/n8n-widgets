// Author: Mugdha Vairagade
// Test helpers: tiny workflow builder and fake metrics.

import type { Metric, N8nConnections, N8nNode, N8nWorkflow, NodeEvaluation } from "../src/index.js";

export type NodeSpec = string | (Partial<N8nNode> & { name: string });
/** [from, to, outputIndex = 0, type = "main"] */
export type EdgeSpec = [string, string, number?, string?];

export function wf(nodes: NodeSpec[], edges: EdgeSpec[], extra: Partial<N8nWorkflow> = {}): N8nWorkflow {
  const list: N8nNode[] = nodes.map((n) =>
    typeof n === "string" ? { name: n, type: "n8n-nodes-base.noOp" } : { type: "n8n-nodes-base.noOp", ...n },
  );
  const connections: N8nConnections = {};
  for (const [from, to, outputIndex = 0, type = "main"] of edges) {
    const byType = (connections[from] ??= {});
    const outputs = (byType[type] ??= []);
    while (outputs.length <= outputIndex) outputs.push([]);
    outputs[outputIndex]!.push({ node: to, type, index: 0 });
  }
  return { nodes: list, connections, ...extra };
}

/** Every node = 100 ms; Wait nodes read parameters.amount (seconds); "Human" nodes max = Infinity. */
export const fakeTime: Metric = {
  id: "time",
  unit: "ms",
  evaluate(node): NodeEvaluation {
    if (node.type === "n8n-nodes-base.wait") {
      const amount = Number(node.parameters?.amount ?? 0) * 1000;
      return { min: amount, max: amount, flags: [], rule: "fromParam" };
    }
    if (node.type === "test.human") return { min: 100, max: Infinity, flags: ["human-in-the-loop"] };
    if (node.type === "test.unknown") return { min: 100, max: 100, flags: ["unknown-type"] };
    if (node.type === "test.excluded") return { min: 5, max: 5, excluded: true, flags: ["unknown-price"] };
    return { min: 100, max: 100, flags: [], rule: "fixed" };
  },
};

/** Trivial metric: 1 per node. */
export const unitMetric: Metric = {
  id: "unit",
  unit: "n",
  evaluate: () => ({ min: 1, max: 1, flags: [] }),
};

/** Linear chain with periodic IF diamonds and fan-outs; `size` nodes total (approximately). */
export function generateWorkflow(size: number): N8nWorkflow {
  const nodes: NodeSpec[] = [{ name: "n0", type: "n8n-nodes-base.manualTrigger" }];
  const edges: EdgeSpec[] = [];
  let prev = "n0";
  let i = 1;
  while (i < size) {
    if (i % 10 === 0 && i + 3 < size) {
      const c = `n${i}`;
      const a = `n${i + 1}`;
      const b = `n${i + 2}`;
      const m = `n${i + 3}`;
      nodes.push({ name: c, type: "n8n-nodes-base.if" }, a, b, { name: m, type: "n8n-nodes-base.merge" });
      edges.push([prev, c], [c, a, 0], [c, b, 1], [a, m], [b, m]);
      prev = m;
      i += 4;
    } else {
      const n = `n${i}`;
      nodes.push(n);
      edges.push([prev, n]);
      prev = n;
      i += 1;
    }
  }
  return wf(nodes, edges);
}
