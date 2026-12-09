<p align="center"><img src="docs/assets/header.jpg" alt="n8n Run Estimator: the Run estimate panel and the time and cost pill on an n8n canvas" width="100%"></p>

# n8n Run Estimator

Author: Mugdha Vairagade

A static time and cost estimate for n8n workflows. It reads the workflow JSON and shows, on the n8n canvas, how long one run may take and what it may cost. It never runs the workflow.

It is for every n8n user: n8n Cloud workspaces now, and self-hosted n8n later.

**These are estimates, not bills.** Time values start from seed floors, which are assumptions, not measurements. Prices are list prices from a built-in table, with updates published separately (see [Where the prices come from](docs/PRICING.md)). Your provider's invoice is the only real figure.

## Demo

<video src="docs/assets/demo.mp4" controls muted width="100%"></video>

If the player does not load, [watch the demo clip](docs/assets/demo.mp4).

## Packages

| Package | What it does |
|---|---|
| `packages/core` | The engine. Builds the execution graph and adds up any metric into a min, a max, a critical path and a per-node breakdown. |
| `packages/time` | The time metric. Seed floors per node type, Wait and HTTP timeout rules, retries. |
| `packages/cost` | The cost metric, in USD. Token, per-call and plan-based rules, and the n8n Cloud per-execution floor. |
| `packages/pricing` | The versioned pricing table (`src/seed.json`), with its schema and lookup. |
| `packages/extension` | The browser extension: the pill and the "Run estimate" panel on the canvas. |
| `packages/playground` | A standalone page. Paste workflow JSON and see the estimate. Nothing leaves the browser. |

## How to run

You need Node 22 or later and pnpm 10. In PowerShell, from the repo root:

```powershell
pnpm install
pnpm test                                  # run the tests
pnpm gate                                  # typecheck, tests and lint
pnpm --filter @n8n-est/playground dev      # start the playground
pnpm --filter @n8n-est/extension build     # build the extension
```

On macOS or Linux, the same commands work in any shell.

## How to read the estimate

- **Time** is always in seconds. The pill shows the min. The panel shows the min and the max.
- **Max ∞** means a node waits for a person, such as a form page.
- **Cost** is always in USD. A value with `*` was converted from another currency, such as the n8n Cloud floor, which n8n prices in EUR.
- **Plan-based** means the price depends on your subscription. It is never shown as $0.
- **Incomplete** means some node has no price or an unknown host, so the total is too low.
- Click a row in the panel to change a value for this node, this workflow, or all nodes of that type.

Three worked examples, using public n8n templates:

1. [Timed email-verified quiz](docs/examples/01-timed-quiz.md): form waits, a plan-based email, and a manual setup chain that is ignored.
2. [Landing page review with OpenAI](docs/examples/02-landing-page-openai.md): token cost, static text only, and an unknown host.
3. [Email header IP reputation check](docs/examples/03-email-header-ip-reputation.md): parallel branches, plan-based lookups, and a disabled trigger.

Template credits are in `fixtures/templates/CREDITS.md`. The UI spec is in `docs/design.md`. Price sources: `docs/PRICING.md`.

## License

Copyright 2026 Mugdha Vairagade, contact@vmugdha.in.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
