# Developer guide

For people who want to contribute to or extend the widget. If you only want to use it, read the [user guide](../user/GUIDE.md).

## What it is

A Chrome extension (Manifest V3) that shows a static minimum run time and a minimum cost per run on the n8n canvas. It reads the workflow JSON and never runs the workflow.

## Repo map

| Package | What it does |
|---|---|
| `packages/core` | The engine. Builds the execution graph and adds up any metric into a min, a max, a critical path and a per-node breakdown. |
| `packages/time` | The time metric. Seed floors per node type, Wait and HTTP timeout rules, retries. |
| `packages/cost` | The cost metric, in USD. Token, per-call and plan-based rules, and the n8n Cloud per-execution floor. |
| `packages/pricing` | The pricing table (`src/seed.json`), its schema and lookup. See [pricing data](PRICING-DATA.md). |
| `packages/extension` | The extension (WXT + Preact). The pill, the "Run estimate" panel, the options page. All n8n-specific code lives in `src/adapter/`. |
| `packages/playground` | A standalone page. Paste workflow JSON and see the estimate. Nothing leaves the browser. |
| `packages/e2e` | Playwright tests that drive Chromium with the unpacked extension. |
| `fixtures/` | Workflow JSON with hand-checked expected results. See `fixtures/README.md`. |

Design in one paragraph: `core` knows nothing about time or money. A `Metric` module plugs into it and answers "what does this node cost?". Time and cost are two metrics. Overrides layer as node > workflow > user > calibrated > default.

## Run it

You need Node 22 or later and pnpm 10.

```
pnpm install
pnpm test                                  # unit tests
pnpm gate                                  # typecheck, tests and lint (run before a pull request)
pnpm --filter @n8n-est/playground dev      # start the playground
pnpm --filter @n8n-est/extension build     # build to packages/extension/.output/chrome-mv3
```

To try the extension, open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and choose `packages/extension/.output/chrome-mv3`.

End-to-end tests need your own n8n instance. See `packages/e2e/README.md`. Never commit the browser profile it creates. It holds your session cookies.

## How to extend it

| I want to… | Do this |
|---|---|
| Add a node's time floor | Edit `packages/time/src/floors.ts`. Mark the value as assumed. Add a fixture. |
| Detect a new provider | Edit `packages/extension/src/adapter/providers.ts`. Use the node type and the credential **type and name** only. Never read secret values. |
| Add a price | Add an entry to `packages/pricing/src/seed.json` with an official `sourceUrl` and an `asOf` date. See [pricing data](PRICING-DATA.md). |
| Add a new kind of price rule | Add it to the schema in `packages/pricing/src/schema.ts` and to `packages/cost`. Add a test. |
| Support a new n8n version | Test it with `packages/e2e`, then add a row to [TESTED_VERSIONS.md](TESTED_VERSIONS.md). |
| Change the UI | Follow the [UI spec](design.md). Time is always seconds. Money is always USD. Converted values carry `*`, amber colour and a tooltip. |

## Rules for pull requests

- `pnpm gate` must pass.
- Add or update a fixture and its `*.expected.json` when you change an estimate. Check the expected value by hand. Do not paste in the engine's output.
- Do not invent prices. Every price needs an official source link and a date. Leave it out if you cannot confirm it.
- Never read, log or store credential values. Use credential type and name only.
- Do not commit `.env` files, browser profiles or third-party workflow JSON you may not share. Raw third-party templates go in `fixtures/local/`, which is gitignored.
- New files start with a short header naming the author.
- Keep n8n-specific code inside `packages/extension/src/adapter/`.

## Price changes

The published price list is maintained by the project admin. You can:
- open an issue or pull request with the official page link and the new value, or
- add entries for a new provider in `seed.json`. The admin merges them into the published list.

You cannot change what users download. Only the admin can.

## n8n versions

The extension reads n8n's editor state, which can change in any release. The primary target is n8n Cloud on the current 3.x line. 2.x is supported on a best-effort basis. See [TESTED_VERSIONS.md](TESTED_VERSIONS.md).

## Licence

Apache License 2.0. See [LICENSE](../../LICENSE) and [NOTICE](../../NOTICE). By contributing you agree your contribution is licensed the same way. The example workflows in `fixtures/templates` keep their authors' terms. See `fixtures/templates/CREDITS.md`.

This is an independent project. It is not affiliated with n8n GmbH.
