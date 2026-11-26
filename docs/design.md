# UI design spec (from `Estimator widget on the canvas@2x.png`)

Author: Mugdha Vairagade. The source mockup is in the repo root, and its values are samples.

## Pill (always visible on `/workflow/*`)
- Bottom-left, next to n8n's "Fit" zoom control. Dark pill (near-black, white text), fully rounded.
- Content: `⏱ ≥ 1.9s | ≥ $0.0016`. Stopwatch icon, a thin divider between time and cost, monospace numerals.
- Click toggles the panel. Show an "incomplete" marker when any node is excluded or unknown.

## Panel: "Run estimate"
- A floating card above the pill on the left: white, about 16 px radius, soft shadow, close ✕ top-right.
- Tabs: **Time** | **Cost** (the active tab is an indigo-tinted chip).
- Three stat tiles: **Minimum** `≥ 1.9s`, **Maximum** `≥ 5.7s`, **Loops** (`none`, or e.g. `×10 (assumed)`).
- **PER NODE** list, one row per node:
  - Dot: indigo when the node is on the critical (min) path, grey when it is off-path (e.g. "Wait (long branch)").
  - Name, then a source chip: `default` · `user` · `calibrated` · `param` (fromParam) · `workflow` · `node`.
  - Right-aligned monospace value.
  - Flags (unknown, static-text-only, plan-based, human-in-the-loop) show as a small warning chip and a "set a value" prompt.
- **Edit floor** box (opens on row click): title `Edit floor: <node name>`.
  - Segmented scope: **This node** | **This workflow** | **All of type**.
  - `Min [300] ms` input, a **Reset** link, and an indigo **Save** button.
  - On the Cost tab, the same box edits the price, with the unit shown, e.g. `$ / 1M input tokens`.
- Footer: checkbox **Show node badges**, and the small caption "Estimates, not bills" (or "Seed values are assumptions" before calibration).

## Node badges
- A small indigo pill on the node's top-right edge: `+1.2s` (time tab) or `+$0.0004` (cost tab).
- Follows canvas pan and zoom.
- Edges on the critical path are highlighted in solid indigo. Off-path branches stay dashed grey (n8n default).

## Units and currency (owner decision, 2026-11-27)
- **Time is always in seconds:** `0.3s`, `1.9s`, `300.0s` (one decimal). Values below 0.05 s show as `0.0s`, ∞ as `∞`. No ms or minutes in the UI. The edit box may still take input in ms.
- **Money is always in USD.** Any figure that went through currency conversion (e.g. the n8n Cloud per-execution floor, which n8n prices in EUR) is marked in three ways:
  - an asterisk after the value: `$0.0087*`
  - a different colour: amber `#B45309`
  - a tooltip: "Converted from €0.0080 at 1 EUR = 1.09 USD (rate as of YYYY-MM-DD, source)"

  The pill and the totals carry the marker when any part of them was converted.
- **Exchange rates** are data, not code: they ship in the pricing JSON (`fxRates`, with `asOf` and `sourceUrl`). They are never fetched separately in the browser.

## Audience
The extension serves every n8n user: any `*.app.n8n.cloud` workspace, and self-hosted domains later through optional host permissions. The owner's workspace is a **test environment only**. Nothing in the code or the defaults depends on it.

## Tokens
- Accent indigo, about `#4338CA` (hover `#3730A3`, tint `#EEF2FF`). Text `#111827`, muted `#6B7280`, chip bg `#F3F4F6`.
- UI font: system sans. Numerals: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`.
- Everything renders inside a Shadow DOM root, so no n8n CSS leaks in or out.
