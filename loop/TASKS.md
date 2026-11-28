# Build task graph

Status: `todo` · `doing` · `done` · `blocked` · `gate` (waiting on the owner)
Plan: `C:\Users\lenovo\.claude\plans\temporal-doodling-treehouse-of-454df847-af82-4df2-9b2b-a344b12a3fae.md`

| id | wave | task | package | deps | status | acceptance |
|----|------|------|---------|------|--------|-----------|
| W0 | 0 | Workspace scaffold, core types, loop setup | root, core | – | done | `pnpm gate` green |
| W1-A | 1 | Core engine: graph, longest/shortest path, IF/Switch, loops, sub-workflow + cycle guard, layered lookup, `estimate()` | core | W0 | done | unit tests: parallel=max, loop×N, IF min≠max, cycle guard |
| W1-B | 1 | Pricing schema (zod) + v1 seed prices from official pages with `asOf` | pricing | W0 | done | schema tests; every entry has source URL + asOf |
| W1-C | 1 | WXT extension scaffold, Shadow DOM pill (mock) on `*.app.n8n.cloud/workflow/*` | extension | W0 | done | `pnpm --filter extension build` ok; no-op off editor pages |
| W1-D | 1 | Fixtures + expected outputs (synthetic + 3 templates) | fixtures | W0 | done | each fixture has `*.expected.json` |
| W2-A | 2 | Time metric: floor table, fixed/perItem/fromParam, Wait, HTTP timeout+retries | time | W1-A, W1-D | done | fixture tests green |
| W2-B | 2 | Cost metric: perToken heuristic, perCall host, perChar/perUnit, planBased, unknown/incomplete, Cloud floor | cost | W1-A, W1-B, W1-D | done | fixture tests green |
| W2-C | 2 | Provider detection map (node type + credential type/name only) | extension/adapter | W1-B, W1-C | done | unit tests; no secret fields read |
| W2-D | 2 | Playground page (paste JSON → time+cost) | playground | W1-A | done | builds; renders fixture results |
| W2-E | 2 | Core follow-ups from W1-A: (1) several trigger roots = alternative starts (min = min over triggers, max = max), non-trigger orphan roots ignored + flagged; (2) Execute Workflow with `waitForSubWorkflow: false` adds only a dispatch floor for time; (3) Merge in append mode sums item counts for max | core | W1-A | done | unit tests for each |
| W2-F | 2 | Integration: swap playground `src/metrics.ts` to the real createTimeMetric/createCostMetric (with detectProvider + bundled pricing), un-skip "pending W2-E reconcile" fixtures, view the playground in Chrome. Plus: (a) core: manualTrigger roots ignored for totals when other triggers exist (20409 min came from the one-off "create tables" manual chain); (b) core: lift child "cycle" flag onto the calling node; (c) core: `onError: continueErrorOutput` = exclusive outputs like IF; (d) fixture fix: 13-subworkflow withoutResolver time = 200/2000; (e) re-derive 20409 expected min/minPath; (f) detectProvider: triggers, executeWorkflow, splitInBatches, limit, aggregate etc. → kind "builtin" (else real cost marks every workflow incomplete); (g) core: let a metric mark a node incomplete without excluding it (unpriced MCP tool on an agent, fixture 16); (h) fixture 13 cost unknownNodes → ["Run Child"]; refresh fixtures/README multi-root wording | playground, fixtures, core | W2-A, W2-B | done | all fixtures pass; playground renders both tabs |
| W2-G | 2 | Display rules from docs/design.md "Units and currency": formatMs → seconds only; USD only; pricing schema gets `fxRates` {pair, rate, asOf, sourceUrl} (EUR→USD from an official reference rate, e.g. ECB); the cost Cloud floor converts EUR→USD and marks itself `converted` (new flag "converted-currency" + original amount); UI marks converted values with *, amber colour and a tooltip | extension/lib+ui, pricing, cost | W2-F2 | done | tests for format + conversion + marker |
| W3-C1 | 3 | Panel edit box wired to storage (Save/Reset in 3 scopes), estimator controller with MockWorkflowSource, content script uses real metrics | extension | W3-D, W2-G | done | |
| W5-prep | 3 | Playwright harness: Chromium + unpacked extension, persistent profile (gitignored), owner login script, playground smoke test | e2e | W2-F | done | smoke test passes |
| GATE-1 | – | Owner (test environment only; the extension serves all n8n users): a test workspace to log in to once in a Playwright-launched Chromium, the n8n version it runs (recorded in TESTED_VERSIONS.md), and visual sign-off on the pill position | – | W2-* | done | owner answers recorded in STATE.md |
| BUG-1 | 3 | Pill shows "≥ $1.00" for the mock workflow, but the engine cost is min $0, max $0.0015 (incomplete: HTTP api.example.com and Slack unpriced). Check the Pill cost formatting (likely formatUsd(0) or a wrong field). Also make the e2e canvas screenshot wait for the n8n canvas to render | extension/ui, e2e | – | todo | |
| W3-A | 3 | Adapter saved-workflow path (public API) | extension | GATE-1 | todo | |
| W3-B | 3 | Live-edit path (Pinia from `#app`, 300 ms debounce) | extension | GATE-1 | todo | |
| W3-C | 3 | UI: pill, panel, click-to-edit 3 scopes, badges | extension/ui | W2-* | todo | |
| W3-D | 3 | Options page + storage (sync sharded, host-keyed, versioned) | extension/options | W2-* | done | |
| GATE-2 | – | Owner: GitHub Pages location for pricing JSON | – | – | todo | |
| W4-A | 4 | Remote pricing fetch + fallback + "default changed" | pricing | GATE-2 | todo | offline test |
| W4-B | 4 | Calibration from executions API | extension | W3-A | todo | |
| W4-C | 4 | Docs, PRIVACY.md, TESTED_VERSIONS.md | docs | W3-* | paused | |
| W4-D | 4 | `docs/examples/` walkthroughs for 3 templates | docs | W2-D | done | |
| W5 | 5 | E2E with Playwright (Chromium + unpacked extension, owner logs in once to the test workspace), GIF, benchmarks, code + security review, zip | all | W4-* | todo | acceptance criteria in both handoffs |

## v2 backlog (not built in v1)
Gemini, Mistral, Hugging Face, Ollama, ElevenLabs, OpenAI TTS/Whisper, Resend, SendGrid, Twilio, DALL·E, Stability, Replicate, Clerk, Airtable, Notion, Slack. Rule kinds already exist, so these are pricing-data additions.
