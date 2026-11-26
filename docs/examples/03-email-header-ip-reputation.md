# Example 3: Email header IP reputation and spoofing check

Author: Mugdha Vairagade

Original template: [Analyze email headers for IP reputation and spoofing detection - Gmail](https://n8n.io/workflows/2677-analyze-email-headers-for-ip-reputation-and-spoofing-detection-gmail/) (template 2677), by Angel Menendez. Thanks to the creator for publishing it.

Fixture: `fixtures/templates/2677-lookalike-email-header-ip-check.json`. This is a hand-written look-alike. It keeps the same node types and layout, with our own node names and code. The API key in the URL is the placeholder `YOUR_API_KEY`.

## What the workflow does

The workflow receives email headers from a webhook (or from Gmail, but that trigger is disabled). It finds the sender's IP address and looks it up on two IP reputation services. It also checks the SPF, DKIM and DMARC results, then sends one combined answer back to the webhook caller.

## Node table

The numbers are for the look-alike in `fixtures/templates`, which mirrors the original's structure. They come from running the real engine with the shipped defaults (seed floors and the bundled pricing table). Time is in seconds. Cost is in USD.

| Node | Type | Rule (time / cost) | Time (s) | Cost (USD) |
|---|---|---|---|---|
| Webhook | webhook | fixed / free | 0 | $0 |
| Gmail Trigger | gmailTrigger (disabled) | – | 0 (disabled) | $0 (disabled) |
| Set Headers From Webhook | set | fixed / free | 0.001 to 0.005 | $0 |
| Set Headers From Gmail | set | fixed / free | 0.001 to 0.005 | $0 |
| Normalize Headers | set | fixed / free | 0.001 to 0.005 | $0 |
| Pull Received Lines | code | fixed / free | 0.005 to 0.100 | $0 |
| Keep Last Received | limit | fixed / free | 0.001 to 0.005 | $0 |
| Extract Sender IP | set | fixed / free | 0.001 to 0.005 | $0 |
| Sender IP Found? | if | fixed / free | 0.001 to 0.005 | $0 |
| IPQS Lookup | httpRequest (ipqualityscore.com) | fromParam / plan-based | 0.3 to 300.0 | plan-based |
| IP-API Lookup | httpRequest (ip-api.com) | fromParam / plan-based | 0.3 to 300.0 | plan-based |
| No IP Path | noOp | fixed / free | 0.001 to 0.005 | $0 |
| Auth-Results Present? | if | fixed / free | 0.001 to 0.005 | $0 |
| Pull Auth-Results | code | fixed / free | 0.005 to 0.100 | $0 |
| Parse Auth Values | set | fixed / free | 0.001 to 0.005 | $0 |
| Shape Combined Output | set | fixed / free | 0.001 to 0.005 | $0 |
| SPF Present? | if | fixed / free | 0.001 to 0.005 | $0 |
| Pull SPF | code | fixed / free | 0.005 to 0.100 | $0 |
| Aggregate SPF | aggregate | fixed / free | 0.001 to 0.005 | $0 |
| SPF Value | set | fixed / free | 0.001 to 0.005 | $0 |
| SPF Missing | set | fixed / free | 0.001 to 0.005 | $0 |
| DKIM Present? | if | fixed / free | 0.001 to 0.005 | $0 |
| DKIM Found | set | fixed / free | 0.001 to 0.005 | $0 |
| DKIM Missing | set | fixed / free | 0.001 to 0.005 | $0 |
| DMARC Present? | if | fixed / free | 0.001 to 0.005 | $0 |
| Pull DMARC | code | fixed / free | 0.005 to 0.100 | $0 |
| DMARC Value | set | fixed / free | 0.001 to 0.005 | $0 |
| DMARC Missing | set | fixed / free | 0.001 to 0.005 | $0 |
| Merge Checks | merge (3 inputs) | fixed / free | 0.001 to 0.005 | $0 |
| Collect Checks | aggregate | fixed / free | 0.001 to 0.005 | $0 |
| Shape Individual Output | set | fixed / free | 0.001 to 0.005 | $0 |
| Final Output | set | fixed / free | 0.001 to 0.005 | $0 |
| Respond | respondToWebhook | fixed / free | 0.001 to 0.005 | $0 |

## Totals

| | Min | Max |
|---|---|---|
| Time | 0.019 s (the panel shows `0.0s`) | 600.3 s |
| Cost | $0 | $0, with two plan-based nodes |

- **Critical path (max):** Webhook → Set Headers From Webhook → Normalize Headers → Pull Received Lines → Keep Last Received → Extract Sender IP → Sender IP Found? → IPQS Lookup → IP-API Lookup → Auth-Results Present? → SPF Present? → Pull SPF → Aggregate SPF → SPF Value → Merge Checks → Collect Checks → Shape Individual Output → Final Output → Respond.
- **Min path:** Webhook → Set Headers From Webhook → Normalize Headers → Pull Received Lines → Keep Last Received → Extract Sender IP → Sender IP Found? → No IP Path → Auth-Results Present? → SPF Present? → SPF Missing → Merge Checks → Collect Checks → Shape Individual Output → Final Output → Respond.

When `Auth-Results Present?` is false, the SPF, DKIM and DMARC checks run in parallel, and the Merge waits for all three. The paths show the SPF branch because it is the slowest of the three. With the seed floors, this branch is a little faster than the "Authentication-Results present" branch, so the min path takes it.

Almost all of the max comes from the two lookups. Each one sets no timeout, so the engine uses a 5-minute default for each. That is a loose bound. Real lookups usually take well under a second.

All priced parts of this workflow cost $0, so the cost path tells you nothing here.

## Flags and why they appear

- **Plan-based.** Both lookups are priced by plan, not per call. IPQualityScore sells a subscription with a lookup allowance and publishes no per-lookup price. ip-api.com's free endpoint has a rate limit and is for non-commercial use. The panel shows "plan-based" for both, never "$0".
- **Disabled.** `Gmail Trigger` is turned off. It counts 0 for time and cost. It is not marked plan-based while it is disabled.
- **Unknown host:** none. Both lookup URLs start with a fixed host, so the engine knows them, even though the IP part is an expression.
- **Wait exact:** none. There is no Wait node.
- **Human-in-the-loop:** none.
- **Static text only:** none. There is no LLM node.
- **Manual-only chain ignored:** none. There is no manual trigger.

## How to change a value from the panel

1. Click a row in the **PER NODE** list, for example `IPQS Lookup`.
2. Choose the scope:
   - **This node** changes only this node.
   - **This workflow** changes every node of this type in this workflow.
   - **All of type** changes every node of this type in all workflows.
3. Type the new value. For example, set the max of each lookup to 2 seconds if that is what you see. The box takes milliseconds, and the panel shows seconds.
4. Click **Save**. Click **Reset** to go back to the default.

On the **Cost** tab, the same box edits the price, with its unit. If you pay per lookup on your IPQualityScore plan, enter that price for `IPQS Lookup`.

**Tip on assumed items.** This workflow has no Loop node, so the **Loops** tile shows `none`. If you loop over many emails with Loop Over Items, the engine assumes 1 item unless you pin data. The tile then shows `×N (assumed)`. Pin sample data on the trigger, or set the assumed item count (the playground has an "Assumed items" box), so the lookups are counted once per email.

## Canvas view

![Canvas view](./img/3-canvas.png)

(screenshot added after end-to-end testing)

## Read this first

- The time values are seed floors. They are assumptions, not measurements. Change them in the panel when you know your own numbers.
- On n8n Cloud, each run also counts against your plan's executions. That per-execution floor depends on your plan, so it is not included above. n8n prices plans in EUR. When the floor is shown, it is converted to USD and marked with `*`.
- These are estimates, not bills.
