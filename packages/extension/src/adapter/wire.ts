// Author: Mugdha Vairagade
// Wire format of the live-edit bridge between the page-context reader (MAIN world) and the
// content script (isolated world). Types and pure helpers only: safe to import from both sides.
//
// What crosses the bridge is a reduced copy of the workflow: node name, type, typeVersion,
// parameters (secret-looking values redacted), the execution flags the engine reads, credential
// TYPE and NAME only, connections, and pinned-data item COUNTS (never the items).
import type { N8nConnections, N8nNode, N8nWorkflow } from "@n8n-est/core";

/** Fixed `postMessage` channel. Bump the suffix when the wire format changes. */
export const BRIDGE_CHANNEL = "n8n-run-estimator/v1";

/** Cap on pinned-item counts (the engine only multiplies by them). */
export const MAX_PIN_COUNT = 10_000;

/** Who sent a bridge message. */
export type BridgeFrom = "page" | "content";

export interface BridgeEnvelope<T> {
  channel: typeof BRIDGE_CHANNEL;
  from: BridgeFrom;
  payload: T;
}

/** Content script to page: "send me the current state now". */
export interface BridgeRequest {
  type: "request";
}

/** Page to content script: the reader's latest result. */
export interface BridgeSnapshot {
  type: "snapshot";
  result: ReadResult;
}

/** How well a read n8n version is covered. */
export type Support = "primary" | "best-effort";

/**
 * Why the reader gave up:
 * - `version-untested`: the version was read, but it is not 2.x or 3.x.
 * - `version-unreadable`: the editor state is there but exposes no version we can read.
 * - `shape-changed`: the stores are there but the workflow is not in a shape we know.
 * - `no-editor-state`: no Vue app or Pinia store on the page (or the reader never answered).
 */
export type UnsupportedReason = "version-untested" | "version-unreadable" | "shape-changed" | "no-editor-state";

export interface WireWorkflow {
  id?: string;
  name?: string;
  nodes: N8nNode[];
  connections: N8nConnections;
  /** Item count of each pinned node (the engine only needs the length). */
  pinCounts?: Record<string, number>;
}

export type ReadResult =
  | { status: "ok"; n8nVersion: string; support: Support; workflow: WireWorkflow }
  /** The editor is present but the workflow is not loaded yet. Not an error. */
  | { status: "loading" }
  | { status: "unsupported"; reason: UnsupportedReason; n8nVersion?: string };

/**
 * 3.x is the primary target, 2.x best effort. Anything else (1.x, 4.x, junk) is not tested.
 * Returns undefined when `version` does not start with a number.
 */
export function classifyVersion(version: string): Support | "untested" | undefined {
  const m = /^v?(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return undefined;
  const major = Number(m[1]);
  if (major === 3) return "primary";
  if (major === 2) return "best-effort";
  return "untested";
}

/** Short, user-facing wording for the unsupported states (shown in the pill and panel). */
export interface UnsupportedText {
  /** Pill label. */
  title: string;
  /** One or two sentences for the panel. */
  detail: string;
}

export function unsupportedText(reason: UnsupportedReason, n8nVersion?: string): UnsupportedText {
  if (reason === "version-untested") {
    return {
      title: "Not tested on this version",
      detail: `This estimator is tested on n8n 3.x (2.x best effort). It read n8n ${n8nVersion ?? "(unknown version)"}, so it shows no numbers rather than wrong ones.`,
    };
  }
  return {
    title: "Could not read workflow",
    detail:
      reason === "version-unreadable"
        ? "The estimator could not read the n8n version, so it shows no numbers rather than wrong ones."
        : "The estimator could not read this workflow from the n8n editor, so it shows no numbers rather than wrong ones. n8n may have changed since this version was tested.",
  };
}

/** Wire workflow to the engine's workflow type. Pinned items are rebuilt as empty items. */
export function toWorkflow(wire: WireWorkflow): N8nWorkflow {
  const wf: N8nWorkflow = { nodes: wire.nodes, connections: wire.connections };
  if (wire.id !== undefined) wf.id = wire.id;
  if (wire.name !== undefined) wf.name = wire.name;
  if (wire.pinCounts) {
    const pin: Record<string, unknown[]> = {};
    for (const [name, n] of Object.entries(wire.pinCounts)) pin[name] = Array.from({ length: n }, () => ({}));
    wf.pinData = pin;
  }
  return wf;
}
