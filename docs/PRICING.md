# Pricing data

The cost estimate is only as good as the price table behind it. This page says where the prices come from, how
they are published, and how to update them.

## Source of truth

`packages/pricing/src/seed.json` is the table bundled in the extension. Every entry records the official page it
was taken from (`sourceUrl`) and the date it was last checked (`asOf`). Prices are list prices in USD, standard
tier, short context. Batch discounts, regional pricing and cache-write charges are not modelled.

| Entries | Official source |
|---|---|
| OpenAI models (per token) | https://developers.openai.com/api/docs/pricing |
| Anthropic models (per token) | https://platform.claude.com/docs/en/about-claude/pricing |
| n8n built-in nodes, n8n Cloud plans | https://n8n.io/pricing |
| ip-api.com, IPQualityScore, Gmail | the vendors' own plan and limits pages (plan-based, no per-call price) |
| EUR/USD rate | European Central Bank reference rates |

Anything that could not be confirmed on an official page is left out, so the estimate shows it as an unknown price
and marks the result incomplete. Plan-based services are never shown as $0.

## Published copy

The same table is published as `site/n8n-estimator/pricing/v1.json` and served at
`https://www.vmugdha.in/n8n-estimator/pricing/v1.json`. The extension validates every download against the schema
in `packages/pricing/src/schema.ts`, limits prices to sane ranges, keeps the last good copy, and falls back to the
bundled table. It checks for a new copy at most once a day. The host must send `Access-Control-Allow-Origin: *`
(GitHub Pages does this by default). A schema change ships as a new path (`v2.json`) so older installs keep working.

## Updating prices

1. Re-read the official pages above and edit `seed.json`. Set `asOf` to the date you checked.
2. Run `pnpm gate`. Tests validate the schema and the fixtures.
3. Copy the result to `site/n8n-estimator/pricing/v1.json` and publish it to the site.

A published price is a list price on a given date, not a bill. The panel shows each price's source and date.
