# @n8n-est/time

Author: Mugdha Vairagade

The time metric (`id: "time"`, unit `ms`) for `@n8n-est/core`. It gives each node a floor and a range for one run. The engine then adds the values along the workflow graph. The result is a floor with a range, not a prediction.

## API

```ts
import { estimate } from "@n8n-est/core";
import { createTimeMetric, DEFAULT_FLOORS, TIME_TABLE_VERSION } from "@n8n-est/time";

const time = createTimeMetric();                          // built-in defaults
const custom = createTimeMetric({
  table: { node: { "My Wait": {...} }, user: {...}, default: DEFAULT_FLOORS },  // LayeredTable<FloorEntry>
  settings: { httpDefaultTimeoutMs: 30_000 },
});
estimate(workflow, [time]).time;                          // { min, max, criticalPath, ... }
```

| Export | What it is |
|---|---|
| `createTimeMetric(opts?: { table?: LayeredTable<FloorEntry> \| FloorTable; settings?: Partial<TimeSettings> }): Metric` | The metric. A flat `FloorTable` is used as the `default` layer. |
| `FloorEntry` | `{ rule: "fixed" \| "perItem" \| "fromParam", minMs, maxMs, source, note?, param?, unitMs? }` |
| `FloorTable` | Entries keyed by node type, plus `"*"` for unknown types. |
| `DEFAULT_FLOORS`, `TIME_TABLE_VERSION` | Built-in table and its version. Bump the version when a default changes. |
| `DEFAULT_TIME_SETTINGS`, `TimeSettings` | `httpDefaultTimeoutMs`, `retryDefaults`, optional `expressionFallback`. |
| `toLayered`, `UNKNOWN_TYPE_KEY`, `UNIT_MS`, `TIME_NODE_TYPES` | Helpers and constants. |

## Rules

Lookup uses core `resolveLayered`, with priority node name > workflow > user > calibrated > default, under the node type. If no layer has the type, the `"*"` entry is used and the node gets the flag `unknown-type`.

- **fixed**: `minMs` / `maxMs` once per run.
- **perItem**: `minMs × items.min` / `maxMs × items.max`.
- **fromParam**: read parameters. There are built-in handlers for these types:
  - **Wait** (`n8n-nodes-base.wait`): `resume` defaults to `timeInterval`.
    - `timeInterval`: exact `amount × unit` (seconds, minutes, hours, days). If a parameter is omitted, the typeVersion default applies: v1 uses 1 hour, v1.1 and later use 5 seconds.
    - `specificTime`: the absolute date is not resolved statically. The node gets the expression fallback and the flag `expression-unresolved`.
    - `webhook` / `form`: human-in-the-loop, min 0, max Infinity, flag `human-in-the-loop`. With `limitWaitTime: true` and `limitType` `afterTimeInterval` (the default), the max is `resumeAmount × resumeUnit` (defaults 1 hour). If the limit is an expression, the max stays Infinity and the node is also flagged `expression-unresolved`. With `atSpecifiedTime`, the max stays Infinity.
  - **Form** (`n8n-nodes-base.form`): `operation: "completion"` uses the entry floor. Any other operation (a page, which is the default) is human-in-the-loop, like the Wait above.
  - **Send and wait**: `operation: "sendAndWait"` on Gmail, Send Email, Slack, Telegram, Discord, Google Chat, Microsoft Teams, Microsoft Outlook and WhatsApp Business Cloud, and the Chat node (`@n8n/n8n-nodes-langchain.chat`) with `operation: "sendAndWait"` (v1: `waitUserReply` not false). Human-in-the-loop: min 0, max Infinity, flag `human-in-the-loop`. The node's own "Limit Wait Time" option is not read. A per-node user override wins. A plain Chat "send message" uses a 1 to 50 ms floor.
  - **Removed in n8n 3.0**: Function, Function Item, Item Lists, HTML Extract, Cron and Interval (and Start, removed in 2.0) keep their floors, because 2.x workflows still contain them.
  - **HTTP Request**: min is `minMs`. Max for one try is `options.timeout`, or `httpDefaultTimeoutMs` when absent. An expression timeout uses the default and flags `expression-unresolved`.
  - **Other types**: when `param` (a dot path) is set, the value is `param × unitMs`. Otherwise `minMs` / `maxMs` apply.
- **Retries** apply to any node with `retryOnFail: true`: `max = max × maxTries + waitBetweenTries × (maxTries − 1)`. Missing fields default to 3 and 1000 ms, the n8n UI defaults. Retries never raise the min. Without `retryOnFail`, `maxTries` is ignored.
- **Expressions** in a parameter that matters (Wait amount, unit and resume; a generic `param`) give the expression fallback floor and the flag `expression-unresolved`. The fallback is `settings.expressionFallback`, or the resolved `"*"` entry when that is not set. An expression in a parameter that does not matter for time, such as an HTTP URL, is ignored.
- **Sub-nodes** (`ai_*` attachments) add 0 ms. The parent's floor covers the call. The engine does not evaluate them, and the metric also returns 0 if it is called for one.
- **Disabled** nodes return 0 with the flag `disabled`. The engine already does this.
- **Execute Workflow**: only its own overhead. The engine adds the child workflow.

## Seed floors (ASSUMPTIONS, not measurements)

Every default is labelled `assumed, not measured` in its `note`. These values are modest placeholders until the user overrides them or calibration replaces them.

| Node types | min ms | max ms |
|---|---|---|
| Triggers (manual, schedule, cron, webhook, formTrigger, executeWorkflowTrigger, errorTrigger, gmailTrigger, chatTrigger) | 0 | 0 |
| Built-in logic (set, if, switch, filter, merge, noOp, splitInBatches, splitOut, limit, aggregate, sort, removeDuplicates, summarize, itemLists, renameKeys, dateTime, crypto, html, markdown, xml, respondToWebhook, stopAndError) | 1 | 5 |
| Code | 5 | 100 |
| Data Table | 5 | 500 |
| Execute Workflow (own overhead) | 5 | 50 |
| Form completion page | 1 | 50 |
| SaaS calls (gmail, emailSend, slack, googleSheets, googleDrive, notion, airtable, telegram) | 300 | 10000 |
| HTTP Request | 300 | timeout formula |
| LLM nodes (agent, chainLlm, chainSummarization, chainRetrievalQa, openAi, anthropic, informationExtractor, textClassifier, sentimentAnalysis) | 500 | 60000 |
| Wait | exact (from parameters) | exact |
| `"*"` (unknown type) | 100 | 10000 |

Settings defaults, also assumptions:

- `httpDefaultTimeoutMs` is **300000** (5 min). This is used when `options.timeout` is absent. Without the option, n8n sets no short timeout, so a 5-minute bound is a deliberately loose max.
- `retryDefaults` is `{ maxTries: 3, waitBetweenTries: 1000 }`, the n8n node-settings UI defaults.

## Tests

- `test/metric.test.ts`: one test group per rule.
- `test/fixtures.test.ts`: runs every fixture that has an `*.expected.json`, using `fixtures/test-profile.json`. The adapter is in `test/profile.ts`. Known gaps are listed at the top of the test file: a skipped variant with a suspected fixture arithmetic error, and a `cycle` flag that core does not lift from a child workflow.
