# @n8n-est/pricing

Author: Mugdha Vairagade

This package holds the versioned pricing table for the n8n cost estimator: a zod schema, the bundled seed (`src/seed.json`), validation, lookup and merge. Pricing is data, not code.

All prices are **list prices** (standard tier, global endpoint, no batch or volume discounts). They are estimates, not bills.

## API

```ts
import { loadBundled, validatePricing, lookupPrice, mergeTables, cloudPlans } from "@n8n-est/pricing";

const table = loadBundled();                       // validated bundled seed (throws if the seed is invalid)
lookupPrice(table, "openai:gpt-4o-mini");          // PriceEntry | undefined
validatePricing(json);                             // { ok, table, errors }
mergeTables(base, userTable);                      // { table, defaultChanged: string[] }
cloudPlans(table).starter;                         // { pricePerMonth, includedExecutions, currency, ... }
```

- The schema exports are `pricingTableSchema`, `priceEntrySchema`, `cloudPlanSchema`, `priceSchema` and the inferred types (`PricingTable`, `PriceEntry`, `CloudPlan`, ...).
- `mergeTables` keeps `user` and `calibrated` entries from the override. It replaces stale `default`/`remote` copies with the base, and lists in `defaultChanged` the overridden keys whose base `asOf` is newer than the override's.
- `fetchRemote(url, fetchImpl)` is a signature stub only. W4-A implements it.

## Table shape

```jsonc
{
  "version": 1,
  "generatedAt": "2026-11-26T00:00:00Z",
  "currency": "USD",
  "entries": { "<provider>:<model-or-product>": Entry },
  "cloudPlans": { "<plan>": CloudPlan }
}
```

`Entry` is a union discriminated on `rule`:

| rule | price fields |
|---|---|
| `perToken` | `inputPerMTok`, `outputPerMTok`, optional `cachedInputPerMTok` |
| `perCall` | `pricePerCall` |
| `perChar` | `pricePerMChar` |
| `perUnit` | `unit` (`image`, `minute`, `second`, `email`, `message` or `request`), `pricePerUnit` |
| `perItem` | `pricePerItem` |
| `planBased` | `note`: a subscription or free tier, shown as "plan-based" and never as $0 |
| `free` | `note`: an n8n built-in with no marginal cost |

Every entry also has these fields:

- `provider` and `label`
- `source` (`default`, `user`, `calibrated` or `remote`)
- `asOf` (YYYY-MM-DD)
- `sourceUrl` (the official pricing page)
- optional `notes`

Each price must be a finite number from 0 to 10,000. The schema rejects negative values, NaN and anything larger.

## Seed v1 entries

All values were taken from the official pages on the date shown.

### LLMs (`perToken`, USD per 1M tokens: input / cached input / output)

| key | price | asOf | source |
|---|---|---|---|
| `openai:gpt-6.2-astra` | $8 / $0.40 / $40 | 2026-11-26 | https://developers.openai.com/api/docs/pricing |
| `openai:gpt-6.2-sol` | $2 / $0.10 / $10 | 2026-11-26 | same |
| `openai:gpt-6-astra` | $10 / $1 / $50 | 2026-11-26 | same |
| `openai:gpt-6.1-sol` | $2 / $0.10 / $10 | 2026-11-26 | same |
| `openai:gpt-6.1-terra` | $1 / $0.05 / $5 | 2026-11-26 | same |
| `openai:gpt-6-sol` | $2 / $0.20 / $10 | 2026-11-26 | same |
| `openai:gpt-6-luna` | $0.10 / $0.01 / $0.50 | 2026-11-26 | same |
| `openai:gpt-5.6-sol` | $4 / $0.40 / $20 | 2026-11-26 | same |
| `openai:gpt-5.6-terra` | $2 / $0.20 / $12 | 2026-11-26 | same |
| `openai:gpt-5.6-luna` | $0.20 / $0.02 / $1.20 | 2026-11-26 | same |
| `openai:gpt-5.5` | $5 / $0.50 / $30 | 2026-11-26 | same |
| `openai:gpt-5.5-pro` | $30 / – / $180 | 2026-11-26 | same |
| `openai:gpt-5.4` | $2.50 / $0.25 / $15 | 2026-11-26 | same |
| `openai:gpt-5.4-mini` | $0.75 / $0.075 / $4.50 | 2026-11-26 | same |
| `openai:gpt-5.4-nano` | $0.20 / $0.02 / $1.25 | 2026-11-26 | same |
| `openai:gpt-5.2` | $1.75 / $0.175 / $14 | 2026-11-26 | same |
| `openai:gpt-5.1` | $1.25 / $0.125 / $10 | 2026-11-26 | same |
| `openai:gpt-5` | $1.25 / $0.125 / $10 | 2026-11-26 | same |
| `openai:gpt-5-mini` | $0.25 / $0.025 / $2 | 2026-11-26 | same |
| `openai:gpt-5-nano` | $0.05 / $0.005 / $0.40 | 2026-11-26 | same |
| `openai:gpt-4.1` | $2 / $0.50 / $8 | 2026-11-26 | same |
| `openai:gpt-4.1-mini` | $0.40 / $0.10 / $1.60 | 2026-11-26 | same |
| `openai:gpt-4o` | $2.50 / $1.25 / $10 | 2026-11-26 | same |
| `openai:gpt-4o-mini` | $0.15 / $0.075 / $0.60 | 2026-11-26 | same |
| `openai:o3` | $2 / $0.50 / $8 | 2026-11-26 | same |
| `anthropic:claude-fable-5-2` | $8 / $0.20 / $40 | 2026-11-26 | https://platform.claude.com/docs/en/about-claude/pricing |
| `anthropic:claude-mythos-5-2` | $8 / $0.20 / $40 | 2026-11-26 | same (limited availability) |
| `anthropic:claude-fable-5-1` | $10 / $0.25 / $50 | 2026-11-26 | same |
| `anthropic:claude-mythos-5-1` | $10 / $0.25 / $50 | 2026-11-26 | same (limited availability) |
| `anthropic:claude-fable-5` | $10 / $1 / $50 | 2026-11-26 | same |
| `anthropic:claude-mythos-5` | $10 / $1 / $50 | 2026-11-26 | same (limited availability) |
| `anthropic:claude-opus-5-5` | $4 / $0.20 / $20 | 2026-11-26 | same |
| `anthropic:claude-opus-5` | $5 / $0.50 / $25 | 2026-11-26 | same |
| `anthropic:claude-opus-4-8` | $5 / $0.50 / $25 | 2026-11-26 | same |
| `anthropic:claude-opus-4-7` | $5 / $0.50 / $25 | 2026-11-26 | same |
| `anthropic:claude-opus-4-6` | $5 / $0.50 / $25 | 2026-11-26 | same |
| `anthropic:claude-opus-4-5` | $5 / $0.50 / $25 | 2026-11-26 | same |
| `anthropic:claude-sonnet-5-5` | $2 / $0.10 / $10 | 2026-11-26 | same |
| `anthropic:claude-sonnet-5` | $2 / $0.20 / $10 | 2026-11-26 | same |
| `anthropic:claude-sonnet-4-6` | $3 / $0.30 / $15 | 2026-11-26 | same |
| `anthropic:claude-sonnet-4-5` | $3 / $0.30 / $15 | 2026-11-26 | same |
| `anthropic:claude-haiku-5-5` | $0.10 / $0.01 / $0.50 | 2026-11-26 | same (prompts ≤ 100K tokens; prompts over 100K cost $0.50 / $0.05 / $2.50) |
| `anthropic:claude-haiku-4-5` | $1 / $0.10 / $5 | 2026-11-26 | same |

- OpenAI prices are for the standard tier, short context (≤ 272K input tokens) where a long-context tier exists.
- Anthropic "cached" is the cache-hit price. Cache-write prices are not modelled.

### HTTP hosts, email, n8n built-ins

| key | rule | note | asOf | source |
|---|---|---|---|---|
| `host:ipqualityscore.com` | planBased | Subscription with a lookup allowance; 1,000 free lookups; no per-lookup price published | 2026-11-26 | https://www.ipqualityscore.com/plans |
| `host:ip-api.com` | planBased | Free endpoint: 45 requests/min, non-commercial | 2026-11-26 | https://members.ip-api.com/ |
| `host:pro.ip-api.com` | planBased | Pro: €13.3/month paid for 12 months, unlimited requests | 2026-11-26 | https://members.ip-api.com/ |
| `gmail:send` | planBased | Included in Google account / Workspace; 500 emails/day | 2026-11-26 | https://support.google.com/mail/answer/22839 |
| `smtp:send` | planBased | Depends on the user's SMTP provider | 2026-11-26 | https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.sendemail/ |
| `n8n:formTrigger`, `n8n:form`, `n8n:dataTable`, `n8n:set`, `n8n:if`, `n8n:merge`, `n8n:wait`, `n8n:respondToWebhook`, `n8n:switch`, `n8n:code`, `n8n:noOp`, `n8n:stickyNote` | free | Built-in; n8n bills per execution, not per step | 2026-11-26 | https://n8n.io/pricing |
| `n8n:trigger` (every trigger type), `n8n:executeWorkflow`, `n8n:splitInBatches`, `n8n:limit`, `n8n:aggregate`, `n8n:filter`, `n8n:sort`, `n8n:removeDuplicates`, `n8n:splitOut`, `n8n:summarize`, `n8n:dateTime`, `n8n:crypto`, `n8n:html`, `n8n:xml`, `n8n:markdown`, `n8n:compareDatasets`, `n8n:renameKeys`, `n8n:itemLists`, `n8n:stopAndError`, `n8n:executionData`, `n8n:convertToFile`, `n8n:extractFromFile`, `n8n:compression`, `n8n:readWriteFile`, `n8n:debugHelper`, `n8n:jwt`, `n8n:totp`, `n8n:executeCommand`, `n8n:function`, `n8n:functionItem`, `n8n:htmlExtract` | free | Built-in; n8n bills per execution, not per step | 2026-11-27 | https://n8n.io/pricing |
| `n8n-cloud:starter`, `n8n-cloud:pro`, `n8n-cloud:business` | planBased | See `cloudPlans` | 2026-11-26 | https://n8n.io/pricing |

### n8n Cloud plans (`cloudPlans`)

| plan | price | included executions / month | on Cloud | asOf | source |
|---|---|---|---|---|---|
| `starter` | €20/mo, billed annually | 2,500 | yes | 2026-11-26 | https://n8n.io/pricing |
| `pro` | €50/mo, billed annually | 10,000 | yes | 2026-11-26 | https://n8n.io/pricing |
| `business` | €667/mo, billed annually | 40,000 | no (self-hosted only) | 2026-11-26 | https://n8n.io/pricing |

The n8n pricing page shows only EUR prices with annual billing. Monthly-billing and USD prices are not shown, so the plan entries keep `currency: "EUR"`. The cost metric must convert the currency or label it. The owner confirms their own plan at GATE-1.

## How to update prices

1. Open the official pricing page for each provider: the `sourceUrl` of each entry. Use only official pages, never third-party listings.
2. Edit `src/seed.json`. Change the price fields and set `asOf` to the date you read the page (YYYY-MM-DD). If a price can't be verified, remove the entry. Don't guess.
3. Increase the top-level `version` by one and update `generatedAt`. The extension's "default changed" hint compares `asOf` against user overrides.
4. Update the tables in this README.
5. Run the gate from the repo root. The tests check that the seed validates and that every entry has `asOf` and `sourceUrl`.

   ```powershell
   pnpm gate
   ```

   The command is the same on macOS and Linux.

6. To add a new provider, add entries with an existing `rule`. No code change is needed unless a new rule kind is required.
