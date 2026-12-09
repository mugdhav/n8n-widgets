// Author: Mugdha Vairagade
// Absolute paths used by the e2e package. Pure: no side effects.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** packages/e2e */
export const E2E_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = resolve(E2E_DIR, "../..");

/** Unpacked MV3 build produced by `pnpm --filter @n8n-est/extension build`. */
export const EXTENSION_DIR = resolve(REPO_ROOT, "packages/extension/.output/chrome-mv3");

/**
 * Persistent Chromium profile. SENSITIVE: after `login` it holds the owner's n8n session
 * cookies. Gitignored; delete the folder to log out (see README). Set `N8N_E2E_PROFILE_DIR`
 * to use a profile elsewhere (for example from a git worktree).
 */
export const DEFAULT_PROFILE_DIR = process.env.N8N_E2E_PROFILE_DIR?.trim()
  ? resolve(process.env.N8N_E2E_PROFILE_DIR.trim())
  : resolve(E2E_DIR, ".profile");

/** Screenshots written by the tests. Gitignored. */
export const ARTIFACTS_DIR = resolve(E2E_DIR, "artifacts");

export const FIXTURES_DIR = resolve(REPO_ROOT, "fixtures");

/** `N8N_TEST_URL` without a trailing slash, or undefined when unset or blank. */
export function n8nTestUrl(): string | undefined {
  const raw = process.env.N8N_TEST_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : undefined;
}

/** Port for `vite preview` of the playground during e2e runs. */
export const PLAYGROUND_PORT = 4179;
