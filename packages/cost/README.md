# @n8n-est/cost

Author: Mugdha Vairagade

The cost metric for `@n8n-est/core`. It gives a minimum and a maximum cost per workflow run, in USD, from the workflow JSON alone.

**This is an estimate, not a bill.** It uses list prices from a pricing table (standard tier, no batch, volume, caching or regional discounts). Token counts are approximated from static prompt text. Your provider's invoice is the only real figure.

## API

```ts
import { estimate } from "@n8n-est/core";
import { createCostMetric, cloudFloorFromPlan, cloudFloorForPlan } from "@n8n-est/cost";
import { cloudPlans } from "@n8n-est/pricing";
import { detectProvider } from "<extension adapter>";

const cost = createCostMetric({
  prices,                                   // PricingTable | LayeredTable<PriceEntry>; default: bundled table
  detect: detectProvider,                   // injected provider detection
  charsPerToken: 4,                         // default 4
  defaultMaxOutputTokens: 4096,             // default 4096
  cloudFloor: cloudFloorFromPlan(cloudPlans().starter!), // optional
});
const result = estimate(workflow, [cost]).cost;   // { min, max, perNode, unknownNodes, incomplete, perRun }
```

Exports:

- `createCostMetric(opts): Metric` with id `"cost"` and unit `"USD"`.
- `cloudFloorFromPlan(plan: CloudPlan): CloudFloor`: plan price per month ÷ included executions, in the plan's own currency.
- `cloudFloorForPlan(planId, table?)`: the same for a plan id in a pricing table (default: bundled). Returns `undefined` for an unknown plan.
- `promptText`, `staticPart`, `tokensFor`: the static-text and token heuristic.
- Types: `DetectProvider`, `DetectResult`, `DetectOptions`, `ProviderKind`, `CloudFloor`, `CostMetricOptions` (with optional `fxRates`).

### Provider detection is injected

This package does not know n8n node types. Detection lives in the extension adapter (`packages/extension/src/adapter/providers.ts`), because node types and parameter names change between n8n versions.

```ts
type ProviderKind = "llm" | "http" | "email" | "builtin" | "mcp" | "unknown";

interface DetectResult {
  priceKey?: string;      // e.g. "openai:gpt-4o-mini", "host:ipqualityscore.com", "n8n:set"
  candidates?: string[];  // keys to try, most specific first
  kind: ProviderKind;
  provider?: string;
  model?: string;
  host?: string;
  defaultModel?: boolean; // model is n8n's default because the node had none: the note says "default model assumed"
  flags: Flag[];          // e.g. "expression-unresolved"
}

type DetectProvider = (node: N8nNode, attachments: N8nNode[], opts?: { hasPrice?: (key: string) => boolean }) => DetectResult;
```

`attachments` are the node's `ai_*` sub-nodes. The metric passes `hasPrice`, so the detector can pick the first host candidate that has a price.

## Price lookup

The metric tries these keys in order: `priceKey`, then each of `candidates`, then the node type. For each key it calls core `resolveLayered`, so overrides win in this order: per-node (by node name) > workflow > user > calibrated > default. The first key with an entry is used. The result records `key`, `source` and `rule`.

When a price is found, the `unknown-type`, `unknown-price` and `unknown-host` flags from detection are dropped. Other detection flags are kept.

## Rules

`items` is the item count flowing into the node (min / max). `tries` is `maxTries` when `retryOnFail` is on (default 3), else 1. Retries raise only the max.

| rule | min | max | flags |
|---|---|---|---|
| `perToken` | `(in × inRate + 1 × outRate) × items.min` | `(in × inRate + maxOut × outRate) × items.max × tries` | `approximate` always; `static-text-only` if a `{{ }}` was skipped |
| `perCall` | `pricePerCall × items.min` | `pricePerCall × items.max × tries` | |
| `perChar` | `chars × pricePerMChar / 1e6 × items.min` | same with `items.max × tries` | `approximate`; `static-text-only` if stripped |
| `perUnit` | `pricePerUnit × units × items.min` | same with `items.max × tries` | `approximate` when units are assumed |
| `perItem` | `pricePerItem × items.min` | `pricePerItem × items.max × tries` | |
| `planBased` | 0 | 0 | `plan-based` (not unknown, not incomplete) |
| `free` | 0 | 0 | none |

### Tokens (`perToken`)

- Static text is the node's `text` plus `options.systemMessage` (plus any static `messages` list). Lengths are added with no separator.
- An expression value (starting with `=`) loses the leading `=` and every `{{ … }}` segment. A plain string is literal.
- Input tokens = `ceil(chars / charsPerToken)`, rounded up once on the total.
- `maxOut` comes from the model sub-node (or the node itself): OpenAI `options.maxTokens`, Anthropic `options.maxTokensToSample`. Otherwise `defaultMaxOutputTokens` (4096).
- One model call per item. Tool-call loops are not modelled.

### Units (`perUnit`)

For `image`, the unit count comes from a static `n` or `numberOfImages` parameter (top level or in `options`). Every other unit assumes 1 per item and adds `approximate`.

### Tools on an AI Agent

An AI Agent Tool (a sub-agent with its own model sub-node) adds its own token cost to the max, at most one call per item, plus its own tools. With no price for its model it counts as a tool with no price (below). When an agent has a fallback model (input 1), the primary model on input 0 is priced.

Tool sub-nodes of kind `http`, `mcp` or `email` are priced as part of the parent. A tool may not be called, so it adds nothing to the min. It adds at most one call per item to the max. A plan-based tool adds `plan-based` to the parent. A tool with no price adds `unknown-price` (and `unknown-host` for HTTP) to the parent and sets `incomplete: true` on it, so the parent is listed in `unknownNodes` and the result is incomplete. The parent's own cost is still counted (it is not excluded).

### Missing prices

| kind | no entry found |
|---|---|
| `llm`, `http`, `mcp`, `unknown` | `excluded: true`, flag `unknown-price` (plus `unknown-host` for `http`). The engine lists the node and marks the result `incomplete`. |
| `builtin`, `email` | 0, no flag (no marginal cost assumed) |

MCP tools are priced only from a user-set `mcp:<host>` entry.

### Disabled nodes

0 with the flag `disabled`, even when the node is priced or plan-based. The engine does not call the metric for disabled nodes.

## n8n Cloud floor (`perRun`)

When `cloudFloor` is set, `perRun` returns `{ min, max, note, converted?, flags? }` and the engine adds it once per run. `amount` is already plan price ÷ included executions.

The n8n pricing page lists plans in EUR, billed annually, and `cloudFloorFromPlan` keeps that currency. The metric converts a non-USD floor to USD with `convertToUsd` from `@n8n-est/pricing`, using the `fxRates` table (`<FROM>/USD`, e.g. the ECB euro reference rate):

- rates come from `opts.fxRates`, else `prices.fxRates` when `prices` is a pricing table, else the bundled table;
- a converted `perRun` carries `converted: { from, amount, rate, asOf, sourceUrl }` (core `CurrencyConversion`) and `flags: ["converted-currency"]`; the UI shows it with an asterisk, amber colour and a tooltip;
- with no rate for the currency, the amount is kept unconverted, without `converted`, and the note says `not converted to USD`.

A future node price in another currency follows the same path. Without `cloudFloor` there is no per-run cost.

## Flags

| flag | meaning |
|---|---|
| `approximate` | Token or unit count is a heuristic |
| `static-text-only` | Expression text was skipped; the cost is a floor |
| `plan-based` | Subscription or free tier: show "plan-based", never "$0" |
| `unknown-price` | No price entry; the node is excluded and the result is incomplete |
| `unknown-host` | HTTP host not in the pricing table, or not static |
| `disabled` | Node disabled: 0 |
| `converted-currency` | Converted to USD from another currency (on `perRun.flags`; see `converted`) |

## Credentials

The metric never reads `node.credentials`. Results carry only the price key, rule, source, flags and notes. A test checks that no credential id or secret appears in the result JSON.

## Tests

```powershell
pnpm gate
```

- `test/fixtures.test.ts` runs every fixture in `fixtures/index.json` with `fixtures/test-prices.json` and `test/detect-stub.ts`.
- `test/rules.test.ts` covers each rule, overrides, the Cloud floor, performance (< 20 ms added for 200 nodes) and credential safety.
