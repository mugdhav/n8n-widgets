// Author: Mugdha Vairagade
// Runs in the PAGE's JS world (world: MAIN), because the isolated content-script world cannot
// see n8n's Vue app or its Pinia stores. It only reads the editor state and posts a reduced
// snapshot to the content script (see adapter/page-reader.ts). It has no network or storage code.
import { defineContentScript } from "wxt/utils/define-content-script";
import { N8N_CLOUD_MATCH } from "../lib/url";
import { startPageReader } from "../adapter/page-reader";

/** Guards against a second copy (e.g. after the extension is reloaded) posting every snapshot twice. */
const STARTED = Symbol.for("n8n-run-estimator.page-reader");

export default defineContentScript({
  matches: [N8N_CLOUD_MATCH],
  world: "MAIN",
  runAt: "document_start",
  main() {
    const g = globalThis as unknown as Record<symbol, unknown>;
    if (g[STARTED]) return;
    g[STARTED] = true;
    startPageReader(window);
  },
});
