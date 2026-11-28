// Author: Mugdha Vairagade
// One-time manual login: opens the persistent Chromium at N8N_TEST_URL and waits until the
// window is closed. The owner types credentials by hand; this script never reads, fills,
// prints or stores them. Chromium itself keeps the session cookies in the profile folder.
import { launchWithExtension } from "./launch";
import { DEFAULT_PROFILE_DIR, n8nTestUrl } from "./paths";

const say = (s: string) => process.stdout.write(`${s}\n`);

async function main(): Promise<void> {
  const url = n8nTestUrl();
  if (!url) {
    console.error('N8N_TEST_URL is not set. Example (PowerShell): $env:N8N_TEST_URL = "https://<name>.app.n8n.cloud"');
    process.exitCode = 1;
    return;
  }
  const context = await launchWithExtension();
  const closed = new Promise<void>((resolve) => context.on("close", () => resolve()));
  const page = context.pages()[0] ?? (await context.newPage());
  // Closing the last tab ends the session even if the platform keeps Chromium running.
  context.on("page", (p) => p.on("close", () => void closeIfEmpty()));
  page.on("close", () => void closeIfEmpty());
  async function closeIfEmpty(): Promise<void> {
    if (context.pages().length === 0) await context.close().catch(() => undefined);
  }

  await page.goto(url).catch(() => undefined);
  say(`Log in to ${url} in the Chromium window, then close the window.`);
  say(`Session is kept in ${DEFAULT_PROFILE_DIR} (sensitive; delete the folder to log out).`);
  await closed;
  say("Window closed. Login session saved.");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
