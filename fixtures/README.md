# Fixtures

Author: Mugdha Vairagade.

Workflow JSON samples and their hand-computed expected estimates. The engine tests (W2-A time, W2-B cost) load each `*.expected.json`, run `estimate()` on its `fixture` with the TEST tables below, and compare.

```
fixtures/
  test-profile.json      TEST time floors (ms)
  test-prices.json       TEST prices (USD), round made-up numbers
  index.json             every fixture, one line each, plus the acceptance criteria it covers
  synthetic/             NN-name.json + NN-name.expected.json
  templates/             20409 (owner's own, verbatim), look-alikes of 3100 and 2677, CREDITS.md, NODES.md
  local/                 gitignored: raw template downloads (third-party JSON is never committed)
```

To refresh the raw templates (PowerShell; on macOS or Linux use `curl -o`):

```powershell
foreach ($id in 20409, 3100, 2677) {
  Invoke-WebRequest "https://api.n8n.io/api/templates/workflows/$id" -OutFile "fixtures/local/templates/$id.json"
}
```

The API response wraps the workflow: the importable JSON is at `.workflow.workflow`, not `.workflow`. `.workflow.nodes` is a list of node-type descriptors.

## Why TEST tables

Expected values must not move when someone edits the shipped seed floors or real prices. So the fixtures use their own tables. The numbers are round so the arithmetic in `_calc` is easy to check. **They are not real prices.**

## Expected file shape

```jsonc
{
  "fixture": "05-if-branches.json",
  "profile": "../test-profile.json",
  "prices": "../test-prices.json",
  "options": { "assumedItems": 1, "subworkflows": { "<workflow id>": "<fixture file>" } },
  "time": { "min": 200, "max": 16000, "criticalPath": [...], "minPath": [...], "unknownNodes": [], "incomplete": false, "flags": { "<node>": ["..."] } },
  "cost": { "min": 0, "max": 0.001, "unknownNodes": [], "incomplete": false, "flags": { "<node>": ["..."] } },
  "_variants": { "withoutResolver": { ... } },   // optional extra runs with other options
  "_calc": "the arithmetic, by hand"
}
```

- Time is in ms. Cost is in USD. Compare cost with a tolerance (for example `toBeCloseTo(x, 9)`).
- `max: null` means **Infinity** (JSON has no Infinity). It is used for human-in-the-loop waits.
- `flags` lists only nodes that carry a flag. Tests should check that these flags are present (subset). The engine may add more, such as `approximate`.
- `unknownNodes` is compared as a set. It holds the nodes that should show a "set a value" prompt: unknown types, unresolved expressions that matter, unresolved sub-workflows, cycles, and unknown prices (cost).
- `options.subworkflows` maps an Execute Workflow target id to a fixture file. The test turns it into `resolveSubworkflow`.

## Engine semantics the expected values assume

These are the decisions the hand calculations follow. The engine (W1-A, W2-A, W2-B, W2-F1) should match them, or the expected files should change together with the engine.

### Graph

1. **Steps** are nodes joined by `main` connections, keyed by node NAME, as n8n exports them.
2. **Sticky notes** (`n8n-nodes-base.stickyNote`) are ignored. They are not roots and not steps.
3. **Sub-nodes**: any node that is the SOURCE of an `ai_*` connection (`ai_languageModel`, `ai_tool`, `ai_memory`, ...) is part of its target (the parent). It is never a step, never a root, adds 0 ms, and is never on a path. In the time metric it is not looked up, so it is never time-unknown.
4. **Roots** are nodes with no incoming `main` edge (after steps 2 and 3). A root is a **trigger** if its type ends with `Trigger` or is a known trigger type (webhook, formTrigger, manualTrigger, ...; see `packages/core/README.md`). n8n runs one trigger per execution, so:
   - **Trigger roots are alternative starts**: `min` = the shortest trigger chain (min over triggers of their min), `max` = the longest (max over triggers of their max). `minPath` starts at the trigger that gave `min`, `criticalPath` at the one that gave `max`. Ties go to the first trigger in `nodes[]` order.
   - **Manual-only chains**: if any non-manual trigger exists, `manualTrigger` roots are ignored for totals too (note `manual-only chain`). Template 20409's "Run Once To Create Tables" setup chain is the example. Fixture 14's Manual Trigger next to its Execute Workflow Trigger is ignored the same way.
   - **Stray roots**: a non-trigger root, when at least one trigger exists, is ignored for totals (note `not connected to a trigger`), with everything only it feeds. Ignored nodes still appear in `perNode`, but not in the totals, item counts, `unknownNodes` or `incomplete`.
   - **No trigger at all**: every root is a parallel start, like a fan-out: `min = max(root mins)`, `max = max(root maxes)`.
5. **Back-edges** (found by DFS from the roots) are removed. For a Loop Over Items node the back-edge closes the loop body. For any other cycle (for example the retry path in template 20409) the cycle body counts **once**. No extra flag is set.
6. **Reference algorithm** (suffix values, bottom-up on the DAG). For each node: `value = own × runs + combine(outputs)`.
   - Within ONE output index, several targets run in **parallel**: take the max for both min and max.
   - Across output indexes of an **exclusive** node (IF, Switch, or any node with `onError: "continueErrorOutput"`, whose error output is index 1): min takes the smallest branch and max the largest. An output with no connection is a branch worth 0. IF has 2 outputs. Switch has as many as it has rules.
   - Across output indexes of any other node: max (they are not alternatives).
   - Paths follow the branch that produced the value. Ties go to the lowest output index, then to the first-listed target. `null` (Infinity) beats any finite number.
   - Merge needs no special handling: suffix values already give `Merge + max(branches)`.
7. **Disabled** nodes add 0 and get the flag `disabled`. Edges through them are still walked, because n8n passes data through a disabled node. A disabled root (template 2677's Gmail Trigger) is still a root.
8. **Paths** list parent-workflow nodes only. Sub-workflow nodes appear in `perNode` of the child, not in the parent's paths.

### Items and loops

- The items reaching a Loop Over Items node come from the `pinData` of the nearest upstream node with pinned data. Otherwise they come from `options.assumedItems` (default 1, flag `assumed-items`).
- `n8n-nodes-base.splitInBatches` v3 has output 0 = `done` and output 1 = `loop`. Iterations = `ceil(items / batchSize)`.
- Loop node value = own (once) + body × iterations + done branch. The body runs first and the done branch runs after it.
- Inside the body each node gets `batchSize` items per run. `fixed` rules ignore items. `perCall` cost is `perCall × items per run × runs`.

### Parameters

- **Omitted parameters take the node's default for that typeVersion**, because n8n exports drop parameters left at their defaults. Fixture 05 tests this on purpose: its Wait node is typeVersion 1.1 with `parameters: {}`, which means 5 seconds.
- A parameter that matters and is an expression (a string starting with `=` that contains `{{ }}`) cannot be resolved. The node gets the fallback floor, the flag `expression-unresolved`, and a place in `unknownNodes`.

## Time rules (test-profile.json)

| Node | min | max |
|---|---|---|
| Triggers (manual, form, webhook, executeWorkflowTrigger, gmailTrigger) | 0 | 0 |
| Listed built-ins (set, code, if, switch, merge, noOp, splitInBatches, limit, aggregate, respondToWebhook, dataTable, emailSend, gmail, form completion page) | 100 | 1000 |
| Unknown type (not in the table) | 100 | 1000, flag `unknown-type`, listed |
| Wait, `resume` timeInterval | amount × unit | same (exact, no overhead) |
| Wait, amount or unit is an expression | 100 | 1000, flag `expression-unresolved`, listed |
| Wait `resume` form or webhook; Form node page (operation other than `completion`) | 0 | null, flag `human-in-the-loop` |
| HTTP Request | 300 | `timeout × maxTries + waitBetweenTries × (maxTries − 1)` |
| AI Agent, Basic LLM Chain | 500 | 30000 |
| Execute Workflow | 100 + child min | 1000 + child max |

- HTTP `timeout` is `options.timeout`. When it is absent, use 10000 (a TEST assumption).
- HTTP retries are node-level fields (`retryOnFail`, `maxTries`, `waitBetweenTries`), not parameters. Without `retryOnFail: true`, maxTries is 1. With it, missing fields default to 3 and 1000 ms. Retries raise only the max.
- A human-in-the-loop wait with `limitWaitTime: true` and a literal `resumeAmount` and `resumeUnit` gets max = that limit. If the limit is an expression (template 20409's Quiz Form1), max stays null and the node is also flagged `expression-unresolved` and listed.
- Execute Workflow with an unresolved target: own floor only, flag `subworkflow-unresolved`, listed (fixture 13 `withoutResolver`: `Run Child`). This holds for every metric, so cost lists it too.
- Execute Workflow whose target is already on the call stack: own floor only (no recursion), flag `cycle`. For both `cycle` and `subworkflow-unresolved`, the flag and the `unknownNodes` entry go on the calling Execute Workflow node **in the top-level workflow** (fixture 14: `Call B`; fixture 14b: `Call A`).
- Time is `incomplete` only if a node is excluded. No current time rule excludes a node, so every time fixture has `incomplete: false`.

## Cost rules (test-prices.json)

- **Free built-ins** (list in `free.types`, which includes Wait, Form, Execute Workflow and triggers) cost exactly $0. They are not unknown and not plan-based. Execute Workflow cost = $0 + child cost.
- **LLM** (Agent or Chain with an attached chat-model sub-node). The price key is `<provider>:<model value>`, for example `openai:gpt-4o-mini` or `anthropic:claude-sonnet-5-5`.
  - Static text = the literal part of the parent's `text`, plus `options.systemMessage`. Remove the leading `=` and every `{{ … }}` segment. Lengths are added together with no separator.
  - Input tokens = `ceil(total chars / 4)`, rounded up once on the total.
  - `min = in × inRate + 1 × outRate`.
  - `max = in × inRate + maxOut × outRate`. `maxOut` comes from the model sub-node: OpenAI `options.maxTokens`, Anthropic `options.maxTokensToSample`. Otherwise use `defaultMaxOutputTokens` (4096).
  - One model call per parent run. Tool-call loops are not modelled.
  - Flags: `approximate` always. `static-text-only` also when any `{{ }}` was skipped.
- **HTTP Request**: the price key is `host:<hostname>` from a literal URL. An expression URL with a literal host (`=https://ipqualityscore.com/...{{ }}`) still resolves the host. A URL that is fully an expression has an unknown host.
  - `perCall`: `min = perCall × items`, `max = perCall × items × maxTries`.
  - Unknown host: excluded, flags `unknown-host` and `unknown-price`, listed, `incomplete: true`.
- **Plan-based** (Gmail, Gmail Trigger, Send Email/SMTP, ip-api.com): adds 0 to the number, flag `plan-based`, not unknown, not incomplete. The UI must show "plan-based", never "$0".
- **MCP tools**: priced only from a user-set `mcp:<host>` per-call price. None is set in the test table. An MCP Client Tool is a sub-node, so its parent carries the gap: the AI Agent gets `unknown-price`, is listed in cost `unknownNodes`, and cost is `incomplete: true`. The agent is **not excluded**: its LLM cost still counts, and the MCP calls add $0 (fixture 16).
- **Incomplete without excluding**: a metric may mark a node incomplete without excluding it, as for the MCP tool above. The node keeps its value and is listed, and the result is `incomplete: true`.
- **Unknown node type**: excluded, `unknown-price`, listed, `incomplete: true`.
- **Disabled** nodes cost 0 and are flagged `disabled`, even when their type is priced or plan-based.
- **Branches and loops** use the same combine rules as time (parallel = max, exclusive = min/max, loop body × iterations).
- **n8n Cloud per-execution floor**: `settings.cloudPlan` is null, so `perRun` is absent and adds $0.

## Node coverage fixtures (n8n 3.x)

- **17** If and Switch with `alwaysOutputData: true`. In n8n 3.0 such a node adds an empty item only when every output is empty, so the static estimate equals the one without the setting (exclusive branches, an unconnected output is a branch worth 0).
- **18** AI Agent v3 with an OpenAI Chat Model that has no `model` parameter, plus memory and an AI Agent Tool v3 with its own default-model OpenAI Chat Model. The default model on n8n 3.x is `gpt-6.1-terra`, priced here with a TEST entry in `test-prices.json`. The agent tool is a sub-agent: its own model call adds to the cost max only (it may not be called). The cost fixture tests use `packages/cost/test/detect-stub.ts`; the real detection is checked against fixture 18 in `packages/extension/src/adapter/nodes.test.ts`.

## Template fixtures

- `templates/20409-timed-quiz.json` is the owner's own template, copied verbatim from `.workflow.workflow`.
- `templates/3100-lookalike-*.json` and `templates/2677-lookalike-*.json` are hand-written stand-ins. They have the same node types and topology, with our own names and text. See `templates/CREDITS.md` and `templates/NODES.md`.
- The look-alike of 3100 uses the test model `gpt-4o-mini` instead of the original's model, so the test price table can price it.
