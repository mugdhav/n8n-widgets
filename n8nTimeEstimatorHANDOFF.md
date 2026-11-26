# Handoff: n8n Time Estimator Widget

Audience: Claude Code. Owner: Mugdha Vairagade. Date: 2026-11-17.

## Goal

Show a minimum execution time on the n8n canvas while the user builds a workflow, before any run. The estimate comes from static analysis of the workflow graph and node parameters. Output is a floor with a range, not a prediction.

## Requirements

### Functional

- Compute total minimum time, maximum time, and the critical path from workflow JSON.
- Treat sequential nodes as additive and parallel branches as the max of the branches.
- Use exact durations for Wait nodes.
- Use timeout and retry settings to bound HTTP Request nodes.
- Multiply loop bodies by iteration count for Split In Batches and similar nodes. Take the count from pinned data or a user-set "assumed items" value.
- For IF and Switch nodes, use the shortest branch for the minimum and the longest for the maximum.
- Look up per-node-type floors from an editable table. Unknown node types fall back to a default floor and are flagged.
- Show a floating pill on the canvas, for example `⏱ ≥ 4.2s`.
- Show an expandable panel with the critical path and a per-node breakdown.
- Show optional per-node badges that follow canvas pan and zoom.
- Re-estimate on workflow change with a 300 ms debounce.
- Optional phase 2: calibrate floors from observed per-node minimums in execution history.

### Non-functional

- Estimator core is a pure TypeScript package with no browser or DOM dependency.
- Core estimate runs in under 50 ms for 200 nodes.
- UI renders inside a Shadow DOM so n8n styles cannot leak in.
- No data leaves the browser. No external servers.
- All n8n coupling lives in one adapter module.
- Target n8n versions: pin and document the tested version range.

### Out of scope

- Predicting actual runtime or third-party latency.
- Editing workflows from the widget.
- Firefox and Safari support in the first release.

## Tech stack and cost

- TypeScript, Vitest, pnpm.
- Extension shell: WXT or Vite with CRXJS, Manifest V3.
- UI: Vue 3 or Preact in a Shadow DOM.
- Storage: `chrome.storage.local`.
- Cost: free to build and run. Chrome Web Store publishing is a one-time $5 fee.

## Architecture

Three layers, like an ingest, transform, render pipeline.

1. Ingest: the adapter gets the workflow graph.
2. Estimate: `estimate(workflow, profile)` returns `{ min, max, criticalPath[], perNode{} }`.
3. Render: pill, panel, and badges.

Suggested layout:

```
packages/core/        # pure estimator, floor table, types, tests
packages/extension/   # WXT app: content script, injected script, UI
  src/adapter/        # ALL n8n-specific code (API, store, DOM selectors)
  src/ui/
fixtures/             # exported workflow JSON samples
```

## User-editable floor table

The table resolves in layers, like config inheritance. Highest priority first:

1. Per-node override: one node in one workflow.
2. Per-workflow override: a node type, scoped to one workflow.
3. User override: a node type, global.
4. Calibrated value: from execution history, if enabled.
5. Built-in default: shipped with the extension and versioned.

Entry shape:

```json
{
  "n8n-nodes-base.httpRequest": {
    "rule": "fixed",
    "minMs": 300,
    "maxMs": 5000,
    "source": "user"
  }
}
```

Rule kinds:

- `fixed`: a flat floor.
- `perItem`: the floor multiplied by the item count.
- `fromParam`: read a node parameter, for example the Wait node amount and unit.

Editing UX:

- In the panel, click a node row to edit its value. Offer three scopes: this node, this workflow, all nodes of this type.
- An options page lists the full table with search, a source badge (default, user, calibrated), reset to default, and JSON import and export.
- Unknown node types and unresolved expressions show a "set a value" prompt.

Storage:

- Overrides live in `chrome.storage.sync`. Quota is about 100 KB total and 8 KB per item, so shard keys per node type.
- Calibrated data and large caches live in `chrome.storage.local`.
- Key all data by instance host to keep workspaces separate.
- Store a table version number. When a new release changes a default, keep the user override and show a "default changed" hint.

Public-extension requirements:

- Validate imported JSON against a schema (zod) and clamp values to sane ranges.
- Ship no remote code.
- Publish a privacy policy stating that nothing leaves the browser.

## Cloud-specific notes

- Narrow host permission to `https://*.app.n8n.cloud/*` to ease Chrome Web Store review.
- The live-store path needs no API key, so the core estimate works without the public API.
- Calibration needs the public API. Confirm plan availability first and degrade gracefully when the API is unavailable.

## Build order

1. Scaffold the pnpm workspace and `packages/core` with types for workflow, node, and connection.
2. Implement graph building, longest-path and shortest-path algorithms, and loop and branch handling.
3. Add the floor table and per-node-type rules. Cover with unit tests on fixtures.
4. Build a standalone page where the user pastes workflow JSON and sees the estimate. This validates the logic without n8n coupling.
5. Scaffold the extension. Mount the pill in a Shadow DOM on `/workflow/*`.
6. Implement the adapter, saved-workflow path first using the public API.
7. Implement the live-edit path by reading the n8n frontend store from page context.
8. Add per-node badges and the panel.
9. Add calibration from the executions API.
10. Package, document, and test against the pinned n8n versions.

## Integration notes

- Saved workflow: `GET /api/v1/workflows/:id` with header `X-N8N-API-KEY`. This is the public, stable route.
- Session route: `/rest/workflows/:id` uses the browser cookie but is internal and can change.
- Live unsaved edits: an injected page-context script reads the Pinia store from the Vue app instance on `#app`. Verify the store shape against the pinned n8n version.
- Node badges: find node elements in the canvas DOM and position overlays using the canvas transform. Confirm selectors in DevTools.
- Calibration: `GET /api/v1/executions?includeData=true`, then derive per-node minimum durations.

## Acceptance criteria

- Pasted fixture workflows produce the expected min, max, and critical path in tests.
- On a live editor, adding a Wait node of 5 s raises the pill value by at least 5 s within 1 s.
- Parallel branches report the max, not the sum.
- Unknown node types are listed in the panel, not silently ignored.
- No console errors on n8n pages that are not workflow editors.
- Removing the extension leaves the editor unchanged.

## Caveats

- n8n has no official canvas extension API. The live-edit path depends on internal Vue and Pinia structures and DOM selectors that can break on any release.
- The internal `/rest` endpoints are undocumented and may change.
- The public API needs an API key. Store it in `chrome.storage.local` and never log or display it.
- Static estimates cannot know input item counts, third-party latency, LLM response time, or which branch runs. Present results as a floor and a range.
- Seed floor values are assumptions, not measurements. Label them as such until calibrated.
- Execution history may be pruned or disabled on some instances, which limits calibration.
- Manual and test executions run slower in the editor, so do not calibrate from them.
- Chrome Web Store review of host permissions can take time. Request the narrowest host patterns possible, ideally a user-configured n8n URL.
- Self-hosted n8n often runs at custom domains, so match patterns must be configurable.
- Sub-workflows called via Execute Workflow nodes need recursive estimation. Guard against cycles.
- Expression-driven parameters, for example a Wait time set by `{{ }}`, cannot be resolved statically. Fall back to the default floor and flag it.

## Environment and constraints

- Platform: Windows 11. Use PowerShell commands in docs and note macOS and Linux equivalents where they differ.
- Work only in the project working directory. Do not touch other applications or resources without approval.
- Never print, echo, or log credential values.
- Creator name for any public package, commit, or file header: Mugdha Vairagade.

## Decisions made

- Release type: public extension on the Chrome Web Store.
- First hosting target: n8n Cloud. Self-hosted support comes later through optional host permissions.
- Floor table: user-editable from the first release.

## Open questions for the owner

- Which n8n Cloud version range to pin and test against first?
- Which Cloud plans include the public API? Confirm before promising the calibration feature.
- Should a community-shared floor table be considered after launch?
