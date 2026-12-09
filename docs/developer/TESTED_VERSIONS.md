# Tested n8n versions

Author: Mugdha Vairagade

The extension reads n8n's internal frontend state and canvas DOM, which can change on any release. This file records the n8n versions the extension was tested against.

| n8n version | Hosting | Tested on | Result | Notes |
|---|---|---|---|---|
| 3.5.5 | n8n Cloud (owner's test workspace) | not yet | to be tested | Current Cloud version (2026-12-09). Primary target. Live run attempted 2026-12-10 but the saved session had expired (redirect to /signin); retest after logging in again. |
| 2.49.8 | n8n Cloud (owner's test workspace) | 2026-11-28 | partial | The pill showed and the extension raised no errors. The live workflow reader was not tested. n8n 2.x now gets security fixes only. |

The owner's workspace is a test environment only. The extension serves every n8n Cloud workspace; self-hosted support is planned through optional host permissions.

## How to add a row
1. Log in once: `pnpm --filter @n8n-est/e2e login` (see `packages/e2e/README.md`).
2. Run `pnpm --filter @n8n-est/e2e test`.
3. Add the version (Help → About n8n), the date and the result.
