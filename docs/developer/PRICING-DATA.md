# Pricing data

How the price table is built, merged and sourced.

## Where the data lives

| What | Where | Role |
|---|---|---|
| Published list | `https://www.vmugdha.in/n8n-estimator/pricing/v1.json` | The master copy. Maintained by the project admin. |
| Bundled snapshot | `packages/pricing/src/seed.json` | A copy of the published list taken at release time. It is the first-run table and the fallback. |
| User values | the browser's extension storage | Prices a user typed in. They override everything. |

Data flows one way: **published list → `seed.json`**. Nothing in this repo writes to the website, so an old `seed.json` can never overwrite newer published prices.

## How the extension picks a table

1. Start from the bundled snapshot. It works offline and on first run.
2. About once a day, download the published list. Validate it with the zod schema in `packages/pricing/src/schema.ts`. Prices outside the allowed range are rejected.
3. Keep the last good download. If a download fails or is invalid, keep using the last good one, or the snapshot.
4. If both exist, use the one with the later `generatedAt`. An older table never replaces a newer one.
5. Apply user and calibrated values on top (`mergeTables`).

> **Status:** the first release (MVP) does not download prices. Steps 2 to 4 are planned for a later version (task W4-A, `fetchRemote` is a stub). Today the extension uses the bundled snapshot only. The published list is kept ready for that version.

## Format

One JSON file with `version`, `generatedAt`, `currency` (USD), `entries`, `cloudPlans` and `fxRates`. Each entry has a key such as `openai:gpt-5.4-mini`, a `rule` (`perToken`, `perCall`, `perChar`, `perUnit`, `perItem`, `planBased`, `free`), a `source`, an `asOf` date and an official `sourceUrl`.

A breaking format change ships as a new path (`v2.json`). Installed extensions keep reading `v1.json`.

## What is in it

Prices are list prices in USD, standard tier, short context. Batch discounts, regional pricing and cache-write charges are not modelled.

| Entries | Official source |
|---|---|
| OpenAI models (per token) | https://developers.openai.com/api/docs/pricing |
| Anthropic models (per token) | https://platform.claude.com/docs/en/about-claude/pricing |
| n8n built-in nodes and n8n Cloud plans | https://n8n.io/pricing |
| ip-api.com, IPQualityScore, Gmail | the vendors' own plan and limits pages (plan-based, no per-call price) |
| EUR/USD rate | European Central Bank reference rates |

A price that could not be confirmed on an official page is left out. The estimate then shows an unknown price and marks the result incomplete. Plan-based services are never shown as $0.

## Proposing a correction

Open an issue or pull request with the official page link, the new value and the date you checked it. The admin verifies it and updates the published list.
