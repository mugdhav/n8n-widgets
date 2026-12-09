// Author: Mugdha Vairagade
// Launches Playwright's own Chromium with the unpacked extension in a persistent profile.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type BrowserContext } from "@playwright/test";
import { DEFAULT_PROFILE_DIR, EXTENSION_DIR, REPO_ROOT } from "./paths";

export interface LaunchOptions {
  /** Persistent profile folder. Defaults to packages/e2e/.profile (sensitive, gitignored). */
  profileDir?: string;
}

/** Builds the extension once if `.output/chrome-mv3/manifest.json` is missing. */
export function ensureExtensionBuilt(): string {
  if (!existsSync(join(EXTENSION_DIR, "manifest.json"))) {
    execSync("pnpm --filter @n8n-est/extension build", { cwd: REPO_ROOT, stdio: "inherit" });
  }
  if (!existsSync(join(EXTENSION_DIR, "manifest.json"))) {
    throw new Error(`Extension build not found at ${EXTENSION_DIR}`);
  }
  return EXTENSION_DIR;
}

/**
 * Opens a headed Chromium (extensions need a headed browser) with only our extension loaded.
 * The profile persists between runs so the owner's manual login survives.
 */
export async function launchWithExtension(opts: LaunchOptions = {}): Promise<BrowserContext> {
  const ext = ensureExtensionBuilt();
  const profileDir = opts.profileDir ?? DEFAULT_PROFILE_DIR;
  mkdirSync(profileDir, { recursive: true });
  return chromium.launchPersistentContext(profileDir, {
    headless: false,
    channel: "chromium",
    viewport: null,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
}

/**
 * The same persistent profile (so the same n8n session) with extensions switched off. Used to
 * compare the editor with and without the extension. Close any other context on the profile first.
 */
export async function launchWithoutExtension(opts: LaunchOptions = {}): Promise<BrowserContext> {
  const profileDir = opts.profileDir ?? DEFAULT_PROFILE_DIR;
  mkdirSync(profileDir, { recursive: true });
  return chromium.launchPersistentContext(profileDir, {
    headless: false,
    channel: "chromium",
    viewport: null,
    args: ["--disable-extensions"],
  });
}

/** True when the profile folder exists (a prior `login` ran). Does not look inside it. */
export function profileExists(profileDir: string = DEFAULT_PROFILE_DIR): boolean {
  return existsSync(profileDir);
}
