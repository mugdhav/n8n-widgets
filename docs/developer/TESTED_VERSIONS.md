# Tested n8n versions

Author: Mugdha Vairagade

The extension reads n8n's internal frontend state and canvas DOM, which can change on any release. This file records the n8n versions the extension was tested against.

| n8n version | Hosting | Tested on | Result | Notes |
|---|---|---|---|---|
| 3.5.5 | n8n Cloud (owner's test workspace) | 2026-12-10 | partial | Verified live: on `/home/workflows` there is no pill and no extension errors. On `/workflow/new` the pill mounts inside its shadow root within 3 s. The editor's own state was inspected on this version: the version string `3.5.5` is in the `root` store (`versionCli`), and the open workflow is in the `workflowDocuments/<id>@latest` store (nodes, connections, pinned data, name, id). The live reader (W3-B) was written from that layout. Verified offline only: the reader and bridge on hand-made fixtures, and in real Chromium against a fake editor page (`packages/e2e/tests/editor-bridge.spec.ts`). Not verified: the reader against a real 3.5.5 canvas (the saved login expired before the first live run), and the live tests `adding a Wait 5 s node...` and `disabling the extension...`, which are written but not yet run live. |
| 2.49.8 | n8n Cloud (owner's test workspace) | 2026-11-28 | partial | The pill showed and the extension raised no errors. The live workflow reader was not tested. n8n 2.x now gets security fixes only. |

The owner's workspace is a test environment only. The extension serves every n8n Cloud workspace; self-hosted support is planned through optional host permissions.

## How to add a row
1. Log in once: `pnpm --filter @n8n-est/e2e login` (see `packages/e2e/README.md`).
2. Run `pnpm --filter @n8n-est/e2e test`.
3. Add the version (Help → About n8n), the date and the result.
