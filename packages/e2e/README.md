# @n8n-est/e2e

End-to-end tests. Playwright starts its own Chromium with the unpacked extension
(`packages/extension/.output/chrome-mv3`, built automatically if missing). You do not need
Claude-in-Chrome or your everyday Chrome profile.

The extension is for every n8n user. The live tests run against an n8n Cloud workspace you
choose. You only need it for testing.

## Tests

| Spec | Needs n8n | What it checks |
| --- | --- | --- |
| `tests/playground.spec.ts` | no (always runs) | Builds and previews the playground, pastes `fixtures/synthetic/03-wait-5s.json`, asserts the panel minimum is at least 5.0s, saves `artifacts/playground-03-wait-5s.png` |
| `tests/editor-bridge.spec.ts` | no (always runs) | Serves a fake n8n 3.5.5 editor page on a made-up `*.app.n8n.cloud` URL (Playwright route, throwaway profile). Checks the live path in real Chromium: the pill follows node add and remove within 1 s, the panel lists the open workflow's nodes, an untested version shows "Not tested on this version", an unreadable workflow shows "Could not read workflow", and no secret value or credential id crosses the postMessage bridge. |
| `tests/n8n.spec.ts` | yes | The extension loads. `/home/workflows` has no pill and no console errors from the extension. `/workflow/new` shows the pill in a shadow root within 3 s. Pasting a Wait 5 s node raises the pill by at least 5 s within 1 s. The editor's `data-test-id` set is the same with the extension off (a second Chromium on the same profile with `--disable-extensions`). |

The Wait 5 s test blocks writes to `/rest/workflows` while it edits, so n8n cannot autosave a workflow. If a workflow this run opened exists on the server anyway, `afterAll` prints a warning with its id; delete it by hand (the tests never delete anything).

The n8n tests are skipped when `N8N_TEST_URL` is unset, when the profile folder is missing,
or when the workspace sends you to its sign-in page.

## One-time setup

Install Playwright's Chromium. It goes into Playwright's shared cache, not into this repo.

```powershell
pnpm install
pnpm --filter @n8n-est/e2e install-browser   # = npx playwright install chromium
```

## Windows (PowerShell)

```powershell
$env:N8N_TEST_URL = "https://<name>.app.n8n.cloud"
pnpm --filter @n8n-est/e2e login   # log in by hand in the window that opens, then close it
pnpm --filter @n8n-est/e2e test
```

## macOS / Linux

```sh
export N8N_TEST_URL="https://<name>.app.n8n.cloud"
pnpm --filter @n8n-est/e2e login
pnpm --filter @n8n-est/e2e test
```

Without `N8N_TEST_URL`, `pnpm --filter @n8n-est/e2e test` runs only the playground smoke test.

## The login profile is sensitive

`login` opens Chromium with the persistent profile `packages/e2e/.profile/`. You type your
credentials into n8n yourself. The script never reads, fills, prints or stores them. Chromium
saves the resulting **session cookies** in `.profile/`, so anyone with that folder can act as
you in that workspace until the session expires.

- Set `N8N_E2E_PROFILE_DIR` to use a profile in another folder (for example from a git worktree).
- `.profile/` is gitignored. Never commit, zip or share it.
- To log out and wipe it, close any test browser first, then:

```powershell
Remove-Item -Recurse -Force packages/e2e/.profile
```

```sh
rm -rf packages/e2e/.profile
```

You can also sign out of n8n inside the test browser, which ends the session on the server.

## Output

- `artifacts/`: screenshots (gitignored).
- `test-results/`: Playwright traces and failure output (gitignored).
