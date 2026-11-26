# Handoff: n8n Cost Estimator Module

Audience: Claude Code. Owner: Mugdha Vairagade. Date: 2026-11-17.

Depends on: `handoff-claude-code.md` (time estimator). Build that core first. This module adds a second metric to the same engine and the same extension. It is not a separate extension.

## Goal

Show a minimum cost per workflow run on the n8n canvas before any run. Output is a floor with a range, labeled as an estimate and never as a bill.

## Requirements

### Functional

- Compute `minCost`, `maxCost` and a per-node cost breakdown from workflow JSON.
- Identify the provider from the node type, node parameters, and credential type. Example: credential type `anthropicApi` plus the model parameter selects an Anthropic price entry.
- Never read, request, store, or display credential secrets. Use credential type and name only.
- Price LLM nodes as model rate × static input tokens, plus a 1-token output floor for the minimum.
- Price HTTP Request nodes by host from the pricing table, as a per-call price.
- Price MCP tool calls from a user-set per-call price. If none is set, flag the node as unknown.
- Add an n8n Cloud per-execution floor as plan price divided by included executions. Make the plan a user setting.
- Multiply loop bodies by iteration count. Use the shortest branch for the minimum and the longest for the maximum. Retries raise only the maximum.
- Show subscription-based and free-tier nodes as "plan-based", not $0.
- Flag nodes whose price is unknown and list them in the panel.
- Extend the pill to show time and cost together, for example `⏱ ≥ 4.2s · 💲 ≥ $0.003`.
- Add a cost column to the panel breakdown and optional cost badges per node.

### Non-functional

- Pricing is data, not code. Entries live in a versioned table with `provider`, `unit`, `rule`, and `source` fields.
- The pricing table is user-editable using the same layered override model as the floor table.
- Estimation adds under 20 ms for 200 nodes.
- No credential values appear in logs, storage, or the UI.

### Out of scope

- Exact token counts via provider APIs.
- Reading real billing or usage dashboards.
- Currency conversion beyond a user-selected display currency, if added later.

## Design

Extend the existing engine.

- Generalize `estimate()` to return `{ time: {...}, cost: {...} }`, or accept a list of metric modules.
- Reuse graph traversal, loop handling, branch min and max logic, and the layered override lookup.
- Add rule kinds: `perCall`, `perToken`, `perItem`.
- Override order, highest first: per-node, per-workflow, user, calibrated, built-in default.

Suggested layout:

```
packages/core/        # shared graph and layered-lookup engine
packages/time/        # time rules and floor table
packages/cost/        # cost rules, tokenizer heuristic, types
packages/pricing/     # versioned pricing data and schema
packages/extension/   # one extension, one pill, shared UI
```

Entry shape:

```json
{
  "anthropic:claude-sonnet-5-5": {
    "rule": "perToken",
    "inputPerMTok": 0,
    "outputPerMTok": 0,
    "source": "default",
    "asOf": "YYYY-MM-DD"
  }
}
```

Fill real prices from provider pricing pages at build time. Do not invent values. Every entry carries an `asOf` date.

## Token estimation

- Use a chars-per-token heuristic on static prompt text. Make the ratio configurable.
- Resolve only literal text. Skip `{{ }}` expressions and flag the node as "static text only".
- Label LLM costs as approximate in the UI.

## Pricing data updates

Choose one approach and document it.

- Option A: ship pricing with each release. Simple, but lags provider changes.
- Option B: fetch a static pricing JSON from GitHub Pages at startup, with the bundled copy as fallback. Free to host. Update the privacy policy to disclose the fetch, and validate the JSON against a schema before use.

Recommended: Option B with schema validation and a bundled fallback.

## Build order

1. Refactor `packages/core` into a metric-agnostic engine. Keep all time tests green.
2. Add `packages/pricing` with schema, zod validation, and a small seed table.
3. Implement LLM node pricing with the token heuristic. Add fixtures.
4. Implement HTTP host pricing, MCP per-call prices, and the n8n Cloud execution floor.
5. Add unknown and plan-based flags.
6. Extend the pill, panel, and badges.
7. Extend the options page with a pricing table editor, import and export.
8. Add pricing JSON fetch, fallback, and the "default changed" hint.
9. Test against the pinned n8n Cloud version range.

## Acceptance criteria

- A fixture with one LLM node returns the expected `minCost` from the table.
- Adding a loop of 10 iterations multiplies the loop body cost by 10.
- IF branches give a different `minCost` and `maxCost`.
- Unknown nodes appear in the panel and are excluded from the total, with a visible "incomplete" marker.
- No credential secret appears in any log, storage entry, or rendered text.
- Offline, the bundled pricing table still works.

## Caveats

- Pricing goes stale. This is the main ongoing maintenance cost.
- Static analysis cannot know input size when prompts use expressions. The result is a floor.
- Subscription and free-tier APIs have near-zero marginal cost, so $0 would mislead.
- Provider pricing can vary by region, tier, caching, batch discounts, and volume. The table models list price only.
- Fetching remote pricing data weakens the "nothing leaves the browser" claim unless disclosed.
- n8n Cloud billing is per execution and plan-dependent. Treat the per-execution floor as an approximation.
- Credential types and parameter names can change between n8n versions. Keep provider detection in the adapter module.
- Estimates are not bills. Show that wording in the UI and the store listing.

## Environment and constraints

- Platform: Windows 11. Use PowerShell in docs and note macOS and Linux equivalents where they differ.
- Work only in the project working directory. Do not touch other applications or resources without approval.
- Never print, echo, or log credential values.
- Creator name for any public package, commit, or file header: Mugdha Vairagade.

## Open questions for the owner

- Which providers and models go in the seed pricing table first?
- Fetch pricing remotely (Option B) or ship it bundled (Option A)?
- Should a display currency setting ship in the first release?
