# Loop state (checkpoint)

Last updated: 2026-11-26

## Current
- Wave: 3
- In progress: none. LOOP PAUSED by the owner on 2026-11-28 17:30 IST
- Blocked: –
- Paused for usage limit: no (owner pause, usage 16%)

## Iteration protocol (what each `/loop` firing does)
1. Read `loop/usage.json` (`used_percentage`, `resets_at` epoch s).
   - Missing file: continue, but stop at the first limit error and wake in 30 min.
   - ≥ 85 % and about to start a wave, or ≥ 95 % between steps: update this file, then
     `ScheduleWakeup(min(3600, resets_at − now + 120), noop: true)`. Chain wakeups if the reset is further away.
2. Take all `todo` tasks in `TASKS.md` whose deps are `done`. Skip `GATE-*` (those need the owner: ask and stop).
3. Spawn one agent per task in parallel (`isolation: "worktree"`, disjoint packages).
4. Merge each worktree, then run `pnpm gate`. On failure, add a fix task; after 2 failures, mark it `blocked`.
5. Commit per task (author Mugdha Vairagade), update `TASKS.md` and this file, and wake in 60 s.

## Owner answers
- n8n Cloud URL: (pending GATE-1)
- n8n version: (pending GATE-1)
- Cloud plan price / included executions: (pending GATE-1)
- Pricing JSON location: (pending GATE-2)

## Log
- 2026-11-26: W0 done. Workspace, core types, statusline usage writer, loop skill enabled.
- 2026-11-26: W1-A merged (38 tests, 200-node estimate ~3.8 ms). Decisions: sub-nodes priced by the parent metric; sub-workflow runs add no extra Cloud execution floor. Follow-ups in W2-E.
- 2026-11-26: W1-B merged: 59 seed price entries, all asOf 2026-11-26, from official pages. Cloud plans are EUR annual only (Starter €20/2.5k exec, Pro €50/10k). IPQS has no public per-call price, so it is planBased.
- 2026-11-26: Owner rule: no Co-Authored-By trailer in commits.
- 2026-11-26: W1-C merged: WXT + Preact extension builds to packages/extension/.output/chrome-mv3; 86 tests. Owner to check at GATE-1: pill offsets in src/ui/App.tsx (guessed 240/16 px), visual match with the mockup, and "300ms" vs mockup "0.3s" row formatting.
- 2026-11-26: Remote origin = https://github.com/mugdhav/n8n-widgets.git (owner approved), master pushed.
- 2026-11-26: W1-D merged: 18 synthetic fixtures + 3 template fixtures with hand-computed expected outputs (semantics in fixtures/README.md). Known mismatch to reconcile after W2-E: fixtures treat several roots as parallel, W2-E makes triggers alternatives. The raw template 2677 contains a third-party IPQS key; it stays only in gitignored fixtures/local.
- 2026-11-26: W2-E merged (several triggers = alternative starts; fire-and-forget sub-workflows; Merge append sums items). W2-C merged: detectProvider, which never reads node.credentials. Added free seed entries for switch/code/noOp/stickyNote. 179 tests.
- Open (W2-C), for GATE-1 / v2: default model missing from JSON → unknown-price; n8n Cloud "Gateway credits" LLM billing is not detected; first attached model wins for agents with fallbacks.
- 2026-11-26: W2-D merged: playground reuses extension Pill/Panel in a shadow root; placeholder time metric until W2-F. 190 tests. Usage 87%, so no new wave before the 23:30 reset.
- 2026-11-26: W2-A merged: time metric with assumed seed floors (HTTP default timeout 5 min max). 239 tests pass, 2 skipped, 2 todo; follow-ups folded into W2-F. Usage 92%.
- 2026-11-26: W2-B merged: cost metric. 292 tests pass, 4 skipped, 2 todo. Paused at 96% usage.
- 2026-11-27: Owner decisions: the widget serves all n8n users and the owner's workspace is for testing only; time always in seconds; money always in USD, converted values marked with *, amber colour and a tooltip; E2E via Playwright because Claude-in-Chrome has not worked. Task W2-G added.
- 2026-11-27: W2-F2 merged: every trigger maps to n8n:trigger; 41 core utility nodes are builtin with free seed entries. 328 tests.
- 2026-11-27: W2-F1 merged: manual-only chains dropped, cycle/unresolved flags lifted to the caller, continueErrorOutput treated as exclusive outputs, NodeEvaluation.incomplete. Fixture 14/14b skips pending W2-F4.
- 2026-11-27: W2-F3 merged (fixture corrections). Re-enabled all skipped fixture cases; only 16-mcp-tool waits on W2-G.
- 2026-11-27: W2-F4: playground uses the real time + cost metrics (detectProvider + bundled pricing). Not yet viewed in a browser (W5 Playwright).
- 2026-11-27: W2-G merged: time shown in seconds; USD with conversion marker (ECB EUR/USD 1.0975, rate dated 2026-11-26); agent with an unpriced tool is incomplete. No fixture skips remain.
- 2026-11-27: W3-D merged: override storage (sync, sharded, host-keyed, versioned) and options page. W4-D merged: root README and 3 template walkthroughs computed with the shipped defaults (20409: ≥0.0s / ∞, $0 plan-based; 3100: 0.8–360 s, $0.00002–0.0025, incomplete because of an unknown host; 2677: 0.0–600 s, $0 plan-based). 389 tests.
- 2026-11-28: W5-prep merged: packages/e2e (Playwright). The playground smoke test passes (Wait 5 s fixture shows ≥ 5.0s). The live n8n tests wait for the owner's one-time login.
- 2026-11-28: W3-C1 merged: estimator controller, panel edit box saves and resets in 3 scopes, content script runs real metrics on a mock workflow. 401 tests. GATE-1: owner logged in; n8n Cloud 2.49.8 recorded in docs/TESTED_VERSIONS.md.
- 2026-11-28: GATE-1 passed. Owner logged in once (Playwright profile packages/e2e/.profile, gitignored). Live tests on n8n Cloud 2.49.8: on /home/workflows, no pill and no extension errors; on /workflow/new, the pill appears inside the shadow root within 3 s. Playground smoke test passes. 3 passed, 2 fixme (need W3-B live adapter).
- 2026-11-28: BUG-1 found: the pill shows ≥ $1.00 for the mock workflow, but the engine says $0–$0.0015. Display bug.
- 2026-11-28: W4-C (privacy / store listing / architecture docs) paused before writing anything. Notes for resuming: the manifest description says "Nothing leaves your browser", which conflicts with the planned pricing fetch; optional_host_permissions is https://*/*, so the policy must word it precisely.
- 2026-11-28: Loop paused by the owner. Open owner decisions: pricing JSON location (proposed https://mugdhav.github.io/n8n-widgets/pricing.json on a gh-pages branch; makes the file public).

## Resume here
1. BUG-1 (pill cost display) and the e2e canvas wait.
2. W3-B live adapter: read the workflow from the editor's Pinia store on n8n 2.49.8 (explore with Playwright and the logged-in profile), then un-fixme e2e tests 3 and 4.
3. W3-A saved-workflow path (public API key entered by the owner on the options page), node badges (canvas selectors).
4. W4-C docs, then GATE-2 (pricing location) → W4-A, W4-B calibration, W5.
