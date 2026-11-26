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
NODE_TYPES   // splitInBatches, if, switch, executeWorkflow, stickyNote, merge, executeWorkflowTrigger, manualTrigger type ids
TRIGGER_TYPES
isTriggerType(type: string): boolean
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
| IF / Switch / `onError: "continueErrorOutput"` | `total + max(successors)` | `total + min over output indices of (max over that output's targets)`. An unconnected output counts as a 0-length branch |
| Loop Over Items v3 (with a loop) | `total + R(loop branch) + R(done branch)` | same, with min values |

- A Merge waits for all its inputs, and the longest path models that. When a Merge follows an IF, the min goes through the shorter branch.
- IF has 2 outputs. Switch has `max(wired outputs, rules.values.length + fallback "extra", numberOutputs)`.
- A node with `onError: "continueErrorOutput"` gets one error output after its normal outputs (a plain node: 0 = success, 1 = error; an IF: 0, 1 and 2 = error). Success and error are exclusive, so min takes the shortest output and max the longest. An unwired error output is a 0-length branch.
- `criticalPath` / `minPath` follow the choices made by the DP from the chosen root (see Triggers). For a loop, the path is the loop body, then the done branch.

### Triggers (alternative starts)
n8n runs one trigger per execution, so trigger roots are alternatives, not parallel starts.
- A root is a trigger if its type ends with `Trigger` (case-insensitive) or is in `TRIGGER_TYPES`: `n8n-nodes-base.webhook`, `formTrigger`, `manualTrigger`, `scheduleTrigger`, `executeWorkflowTrigger`, `@n8n/n8n-nodes-langchain.chatTrigger`, `mcpTrigger`, and the legacy `n8n-nodes-base.start`.
- With at least one trigger: workflow `max` = max over triggers of R_max, `min` = min over triggers of R_min. `criticalPath` starts at the longest trigger chain, `minPath` at the shortest.
- Nodes that no trigger reaches (stray roots and everything only they feed) still appear in `perNode`, with the note `not connected to a trigger`. They are left out of the totals, item counts, `unknownNodes` and `incomplete`.
- When the workflow runs as a sub-workflow, only its `executeWorkflowTrigger` (or `start`) roots count as starts if it has any. Other triggers next to it are then treated as not connected.
- Manual triggers only run from the editor. If at least one remaining trigger is not `n8n-nodes-base.manualTrigger`, the manual-trigger roots are dropped: they and the nodes only they reach are left out of the totals exactly like unconnected nodes, with the note `manual-only chain (editor runs only)`. If every trigger is a manual trigger, they count as alternatives as above.
- With no trigger root, every root is a parallel start: `min` and `max` are both the max over all roots (the earlier behaviour).
- Then `metric.perRun` is added once.

### Items (`ctx.items`, always ≥ 1)
Root items come from `pinData[root].length`, otherwise from `options.assumedItems ?? 1`. A node outputs its pinned count if it has pinned data; otherwise it passes its input through. A node's input is the min/max over its incoming edges. A Merge (`n8n-nodes-base.merge`) in append mode outputs every input's items one after another, so its input max is the **sum** of the incoming max counts and its min is the largest incoming min. Append mode means `parameters.mode` is `"append"` or missing: `mode` defaults to `append` in every Merge version (n8n source `Merge/v1/MergeV1.node.ts`, `Merge/v2/MergeV2.node.ts`, `Merge/v3/actions/mode/index.ts`, all `default: 'append'`). Other modes (combine, chooseBranch, ...) use the plain min/max rule. The loop output of splitInBatches carries `min(batchSize, items)`. `executeOnce` nodes get 1 item.

### Loops
For a back-edge `B → S` where `S` is `n8n-nodes-base.splitInBatches`, the body is every node reachable from S's loop output (v3: output 1; v1/v2: output 0) that can reach `B`. This includes the bodies of nested loops. Body nodes run `ceil(itemsInto(S) / batchSize)` times, and the counts multiply for nested loops. `S` itself is counted once.

- `batchSize` defaults to **1 for typeVersion ≥ 3** and **10 for v1/v2**. Sources: n8n source `packages/nodes-base/nodes/SplitInBatches/v3/SplitInBatchesV3.node.ts` (`default: 1`) and the v1/v2 node descriptions (`default: 10`). The n8n docs and forum also describe v3 "default settings (batch size - 1)".
- If the batch size is an expression, iterations range from 1 to items, and `S` gets the flag `expression-unresolved`.
- If the items reaching `S` are assumed rather than pinned, body nodes get the flag `assumed-items`.
- Other back-edges (for example an IF wired back to an earlier node) are removed, and their body counts once.

### Sub-workflows (`n8n-nodes-base.executeWorkflow`)
- The target is `parameters.workflowId`, either a string or a resource locator `{ value }`. When `source: "parameter"`, the engine parses `workflowJson` instead.
- The child workflow is estimated recursively with the same metrics and options. Its path min/max (**without** its `perRun`) is added to the node's value. When `mode: "each"`, that amount is multiplied by the item count.
- Fire-and-forget: when "Wait For Sub-Workflow Completion" is off (`parameters.options.waitForSubWorkflow === false`; a top-level `parameters.waitForSubWorkflow === false` is accepted too), the child is not estimated or added. The node keeps its own value and gets the note `sub-workflow not awaited`. Source: n8n `ExecuteWorkflow/ExecuteWorkflow/ExecuteWorkflow.node.ts` declares `waitForSubWorkflow` inside the `options` collection (default `true`, versions 1 to 1.4). See also the [Execute Sub-workflow docs](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.executeworkflow), "Node options".
- If the child result is `incomplete`, the parent is marked `incomplete` too. The child's `unknownNodes` are not passed up, with one exception: if a counted child node has the flag `cycle` or `subworkflow-unresolved` (including one lifted from a deeper level), the calling Execute Workflow node gets the same flag and a note naming the child node, so it appears in this level's `unknownNodes`. At the top level this puts the prompt on the node the user can see.
- If the id is already on the call stack, the node gets the flag `cycle`. Depth beyond `maxDepth` (default 5), a missing resolver, an expression id, or a target that cannot be resolved all give the flag `subworkflow-unresolved`. In each of these cases the sub-workflow contributes 0.

### Totals and flags
- `excluded` evaluations contribute 0 and set `incomplete`.
- `incomplete: true` evaluations keep their value in the totals, but set the result's `incomplete` and list the node in `unknownNodes`. A metric uses it when part of a node's value is missing, for example an AI Agent whose LLM is priced but whose MCP tool is not.
- Both only apply to counted nodes (reached from an active trigger).
- A node goes into `unknownNodes` if it has any of these flags: `unknown-type`, `unknown-price`, `expression-unresolved`, `unknown-host`, `subworkflow-unresolved`, `cycle`.
- The engine does not handle retries. Metrics read `retryOnFail` / `maxTries` themselves.

### Layered lookup
`resolveLayered` checks the layers in priority order: node (keyed by node name) > workflow > user > calibrated > default (keyed by lookup key). The first defined value wins, including `0`. `Resolved.key` is always the lookup key passed in.
