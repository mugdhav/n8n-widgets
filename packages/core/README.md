# @n8n-est/core

Author: Mugdha Vairagade

A pure TypeScript engine that does not depend on any one metric. It reads n8n workflow JSON, builds the execution graph, and adds up the values from any `Metric` (time, cost, ...) into a min, a max, a critical path and a per-node breakdown. It has no DOM, no `node:` imports and no runtime dependencies.

## API

```ts
buildGraph(workflow: N8nWorkflow): WorkflowGraph
topologicalOrder(graph: WorkflowGraph): string[]
subNodeNames(graph: WorkflowGraph): Set<string>
estimate(workflow: N8nWorkflow, metrics: Metric[], options?: EstimateOptions): EstimateResult
resolveLayered<T>(table: LayeredTable<T>, nodeName: string, key: string): Resolved<T> | undefined
isExpression(v: unknown): v is string
NODE_TYPES   // splitInBatches, if, switch, executeWorkflow, stickyNote type ids
UNKNOWN_FLAGS
```

## Semantics

### Graph
- Sticky notes are dropped.
- `main` connections set the execution order. Every other connection type (`ai_languageModel`, `ai_tool`, `ai_memory`, `ai_outputParser`, ...) attaches the **source** sub-node to the **target** parent (`attachments[parent]`). Sub-nodes are not path steps and are not evaluated on their own. The parent's metric receives them as `ctx.attachments`.
- Back-edges are found by DFS from the nodes that have no incoming edge (in workflow order). They are removed so the graph becomes a DAG, and recorded in `backEdges`.
- Disabled nodes stay in the graph and on paths, but have value 0 and the flag `disabled`. The metric is not called for them.

### Node value
`value = evaluate() (0 if excluded) + sub-workflow`, `total = value × runs`. `0 × Infinity` is taken as `0`, so the result is never NaN.

### Paths (backward DP over the DAG, R(n) = remaining value from n)
| node | max | min |
|---|---|---|
| plain node / Merge / fan-out | `total + max(successors)` | `total + max(successors)`: parallel branches all run |
| IF / Switch | `total + max(successors)` | `total + min over output indices of (max over that output's targets)`. An unconnected output counts as a 0-length branch |
| Loop Over Items v3 (with a loop) | `total + R(loop branch) + R(done branch)` | same, with min values |

- A Merge waits for all its inputs, and the longest path models that. When a Merge follows an IF, the min goes through the shorter branch.
- IF has 2 outputs. Switch has `max(wired outputs, rules.values.length + fallback "extra", numberOutputs)`.
- Workflow `min` / `max` is the max over all roots (every root is treated as a parallel start). Then `metric.perRun` is added once.
- `criticalPath` / `minPath` follow the choices made by the DP from the best root. For a loop, the path is the loop body, then the done branch.

### Items (`ctx.items`, always ≥ 1)
Root items come from `pinData[root].length`, otherwise from `options.assumedItems ?? 1`. A node outputs its pinned count if it has pinned data; otherwise it passes its input through. A node's input is the min/max over its incoming edges. Item counts are not summed at a Merge. The loop output of splitInBatches carries `min(batchSize, items)`. `executeOnce` nodes get 1 item.

### Loops
For a back-edge `B → S` where `S` is `n8n-nodes-base.splitInBatches`, the body is every node reachable from S's loop output (v3: output 1; v1/v2: output 0) that can reach `B`. This includes the bodies of nested loops. Body nodes run `ceil(itemsInto(S) / batchSize)` times, and the counts multiply for nested loops. `S` itself is counted once.

- `batchSize` defaults to **1 for typeVersion ≥ 3** and **10 for v1/v2**. Sources: n8n source `packages/nodes-base/nodes/SplitInBatches/v3/SplitInBatchesV3.node.ts` (`default: 1`) and the v1/v2 node descriptions (`default: 10`). The n8n docs and forum also describe v3 "default settings (batch size - 1)".
- If the batch size is an expression, iterations range from 1 to items, and `S` gets the flag `expression-unresolved`.
- If the items reaching `S` are assumed rather than pinned, body nodes get the flag `assumed-items`.
- Other back-edges (for example an IF wired back to an earlier node) are removed, and their body counts once.

### Sub-workflows (`n8n-nodes-base.executeWorkflow`)
- The target is `parameters.workflowId`, either a string or a resource locator `{ value }`. When `source: "parameter"`, the engine parses `workflowJson` instead.
- The child workflow is estimated recursively with the same metrics and options. Its path min/max (**without** its `perRun`) is added to the node's value. When `mode: "each"`, that amount is multiplied by the item count.
- If the child result is `incomplete`, the parent is marked `incomplete` too. The child's `unknownNodes` are not passed up.
- If the id is already on the call stack, the node gets the flag `cycle`. Depth beyond `maxDepth` (default 5), a missing resolver, an expression id, or a target that cannot be resolved all give the flag `subworkflow-unresolved`. In each of these cases the sub-workflow contributes 0.

### Totals and flags
- `excluded` evaluations contribute 0 and set `incomplete`.
- A node goes into `unknownNodes` if it has any of these flags: `unknown-type`, `unknown-price`, `expression-unresolved`, `unknown-host`, `subworkflow-unresolved`, `cycle`.
- The engine does not handle retries. Metrics read `retryOnFail` / `maxTries` themselves.

### Layered lookup
`resolveLayered` checks the layers in priority order: node (keyed by node name) > workflow > user > calibrated > default (keyed by lookup key). The first defined value wins, including `0`. `Resolved.key` is always the lookup key passed in.
