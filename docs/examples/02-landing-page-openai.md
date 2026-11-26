# Example 2: Landing page review with OpenAI

Author: Mugdha Vairagade

Original template: [Analyze Landing Page with OpenAI and Get Optimization Tips](https://n8n.io/workflows/3100-analyze-landing-page-with-openai-and-get-optimization-tips/) (template 3100), by Not Another Marketer. Thanks to the creator for publishing it.

Fixture: `fixtures/templates/3100-lookalike-landing-page-review.json`. This is a hand-written look-alike. It keeps the same node types and layout, with our own node names and prompt text.

## What the workflow does

You enter a landing page URL in a form. The workflow fetches the page with an HTTP Request. An AI Agent backed by an OpenAI chat model reads the page and returns tips to improve it.

## Node table

The numbers are for the look-alike in `fixtures/templates`, which mirrors the original's structure. They come from running the real engine with the shipped defaults (seed floors and the bundled pricing table). Time is in seconds. Cost is in USD.

| Node | Type | Rule (time / cost) | Time (s) | Cost (USD) |
|---|---|---|---|---|
| Page URL Form | formTrigger | fixed / free | 0 | $0 |
| Fetch Page | httpRequest | fromParam / unknown | 0.3 to 300.0 | not counted (unknown host) |
| Review Agent | agent | fixed / perToken | 0.5 to 60.0 | $0.0000195 to $0.0024765 |
| OpenAI Chat Model | lmChatOpenAi (sub-node) | – | included in Review Agent | included in Review Agent |

The chat model is attached to the agent. It is not a step of its own. The agent's row covers the model call.

How the agent's cost is worked out (model `gpt-4o-mini`, $0.15 per 1M input tokens, $0.60 per 1M output tokens):

- Input: 126 tokens of static prompt text (4 characters per token).
- Output: 1 token at the min. 4096 tokens at the max, because the model node sets no max tokens.
- Min: 126 × $0.15/1M + 1 × $0.60/1M = $0.0000195.
- Max: 126 × $0.15/1M + 4096 × $0.60/1M = $0.0024765.

The panel rounds these to about `$0.00002` and `$0.0025`.

The original template uses a different OpenAI model with high reasoning effort. That model costs more per token. Its prompt is also different. So its cost will not match the look-alike.

## Totals

| | Min | Max |
|---|---|---|
| Time | 0.8 s | 360.0 s |
| Cost | $0.0000195 | $0.0024765, marked incomplete |

- **Critical path (max):** Page URL Form → Fetch Page → Review Agent.
- **Min path:** the same. The workflow is a straight line, so both paths are the same.

The 300 seconds for `Fetch Page` is a loose bound. The node sets no timeout, so the engine uses a 5-minute default.

## Flags and why they appear

- **Unknown host.** `Fetch Page` gets its URL from the form. The URL is an expression, so the engine cannot know the host. The node is left out of the cost, and the cost total is marked incomplete. If the site you fetch has a cost, set a price for this node.
- **Static text only.** The agent's prompt ends with `{{ $json.data }}`, the fetched page. The engine counts only the fixed text. A real page can add thousands of tokens, so the real cost is higher. Treat the cost as a floor.
- **Approximate.** Token counts use a simple rule of 4 characters per token. Real tokenisers differ.
- **Wait exact:** none. There is no Wait node.
- **Human-in-the-loop:** none. The form is the trigger, so the run starts after the person submits it.
- **Plan-based:** none.
- **Manual-only chain ignored:** none. There is only one trigger.

## How to change a value from the panel

1. Click a row in the **PER NODE** list, for example `Fetch Page`.
2. Choose the scope:
   - **This node** changes only this node.
   - **This workflow** changes every node of this type in this workflow.
   - **All of type** changes every node of this type in all workflows.
3. Type the new value. For example, if your pages load in about 2 seconds, set the max of `Fetch Page` near that. The box takes milliseconds, and the panel shows seconds.
4. Click **Save**. Click **Reset** to go back to the default.

On the **Cost** tab, the same box edits the price, with its unit (for example `$ / 1M input tokens` for the agent).

**Tip on assumed items.** This workflow has no Loop node, so the **Loops** tile shows `none`. If you loop over many URLs with Loop Over Items, the engine assumes 1 item unless you pin data. The tile then shows `×N (assumed)`. Pin sample data on the trigger, or set the assumed item count (the playground has an "Assumed items" box), so the agent's cost is multiplied by the real number of pages.

## Canvas view

![Canvas view](./img/2-canvas.png)

(screenshot added after end-to-end testing)

## Read this first

- The time values are seed floors. They are assumptions, not measurements. Change them in the panel when you know your own numbers.
- OpenAI prices are list prices from the bundled pricing table, with their `asOf` date.
- On n8n Cloud, each run also counts against your plan's executions. That per-execution floor depends on your plan, so it is not included above. n8n prices plans in EUR. When the floor is shown, it is converted to USD and marked with `*`.
- These are estimates, not bills.
