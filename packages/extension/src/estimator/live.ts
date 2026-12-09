// Author: Mugdha Vairagade
// The live WorkflowSource: the workflow open in the n8n editor, read by the adapter's page
// reader and received over the bridge. Knows nothing about n8n itself.
import { toWorkflow, unsupportedText, type BridgeClient } from "../adapter";
import type { UnsupportedSnapshot, WorkflowSnapshot, WorkflowSource } from "./source";

/** How long `get()` waits for the page reader's first answer before reporting "cannot read". */
export const FIRST_SNAPSHOT_WAIT_MS = 4_000;

export class LiveWorkflowSource implements WorkflowSource {
  constructor(
    private readonly client: Pick<BridgeClient, "latest" | "waitForFirst" | "subscribe">,
    private readonly firstWaitMs: number = FIRST_SNAPSHOT_WAIT_MS,
  ) {}

  async get(): Promise<WorkflowSnapshot | UnsupportedSnapshot | undefined> {
    const r = this.client.latest() ?? (await this.client.waitForFirst(this.firstWaitMs));
    // No answer at all: the page reader is not running, so nothing can be read.
    if (!r) return { unsupported: { reason: "no-editor-state", ...unsupportedText("no-editor-state") } };
    switch (r.status) {
      case "loading":
        return undefined;
      case "unsupported":
        return {
          unsupported: {
            reason: r.reason,
            ...unsupportedText(r.reason, r.n8nVersion),
            ...(r.n8nVersion !== undefined ? { n8nVersion: r.n8nVersion } : {}),
          },
        };
      case "ok":
        return {
          workflow: toWorkflow(r.workflow),
          ...(r.workflow.id !== undefined ? { workflowId: r.workflow.id } : {}),
          n8nVersion: r.n8nVersion,
          support: r.support,
        };
    }
  }

  subscribe(cb: () => void): () => void {
    return this.client.subscribe(cb);
  }
}
