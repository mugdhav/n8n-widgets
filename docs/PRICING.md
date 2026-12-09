# Where the prices come from

The cost estimate is only as good as its price table. Here is how the table works, in three points.

1. **The seed.** The extension ships with a built-in price table, called the seed. It works straight after install,
   with no setup and offline. Every entry names the official page it was taken from and the date it was checked.
2. **Updates.** Newer prices, kept in exactly the same format as the seed, are published at
   `https://www.vmugdha.in/n8n-estimator/pricing/v1.json`. The extension checks that address at most once a day. It
   uses a download only if it passes validation, and otherwise keeps the last good copy or the seed. A bad or
   unreachable download never breaks the estimate.
3. **Your values win.** Prices you edit in the panel or on the options page always override the seed and the
   downloaded table.

> **Status:** the daily download is not wired into the extension yet. For now the extension uses the built-in seed.

## What is in the table

Prices are list prices in USD, standard tier, short context. Batch discounts, regional pricing and cache-write
charges are not modelled.

| Entries | Official source |
|---|---|
| OpenAI models (per token) | https://developers.openai.com/api/docs/pricing |
| Anthropic models (per token) | https://platform.claude.com/docs/en/about-claude/pricing |
| n8n built-in nodes and n8n Cloud plans | https://n8n.io/pricing |
| ip-api.com, IPQualityScore, Gmail | the vendors' own plan and limits pages (plan-based, no per-call price) |
| EUR/USD rate | European Central Bank reference rates |

A price that could not be confirmed on an official page is left out. The estimate then shows an unknown price and
marks the result incomplete. Plan-based services are never shown as $0.

An estimate is not a bill. The panel shows each price's source and date. Your provider's invoice is the only real
figure.
