// Author: Mugdha Vairagade
// Page-context half of the live-edit path. Runs in the page's own JS world (a MAIN-world content
// script), because the isolated content-script world cannot see the Vue app or its Pinia stores.
//
// It polls the editor state (every POLL_MS, only on editor URLs), and posts a reduced snapshot to
// the content script with window.postMessage whenever it changed. A poll of a fingerprint is used
// instead of store subscriptions: it does not depend on how a given n8n version mutates its
// stores, and an unchanged workflow costs no message. No network calls, no storage, no logging.
import { isEditorUrl } from "../lib/url";
import { readEditorState } from "./read-editor";
import { BRIDGE_CHANNEL, type BridgeEnvelope, type BridgeSnapshot, type ReadResult } from "./wire";

export const POLL_MS = 250;
/**
 * After a page load or a navigation the stores are still filling in. Within this time a
 * "cannot read" result is reported as "loading"; past it, a stuck "loading" becomes "cannot read".
 */
export const GRACE_MS = 15_000;

/** The slice of `window` the reader uses. Tests pass a fake. */
export interface PageEnv {
  location: { href: string; origin: string };
  document: { querySelector(selector: string): unknown };
  postMessage(message: unknown, targetOrigin: string): void;
  addEventListener(type: "message", listener: (e: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (e: MessageEvent) => void): void;
}

export interface PageReaderOptions {
  pollMs?: number;
  graceMs?: number;
  now?: () => number;
}

export interface PageReader {
  /** Read once and post if changed. Exposed for tests. */
  tick(): void;
  stop(): void;
}

/** The Pinia instance of the n8n editor's Vue app, or undefined when there is none. */
export function findPinia(doc: PageEnv["document"]): unknown {
  try {
    const app = doc.querySelector("#app") as { __vue_app__?: { config?: { globalProperties?: { $pinia?: unknown } } } } | null;
    return app?.__vue_app__?.config?.globalProperties?.$pinia;
  } catch {
    return undefined;
  }
}

export function startPageReader(env: PageEnv, opts: PageReaderOptions = {}): PageReader {
  const pollMs = opts.pollMs ?? POLL_MS;
  const graceMs = opts.graceMs ?? GRACE_MS;
  const now = opts.now ?? Date.now;
  let lastHref = "";
  let graceUntil = 0;
  let lastKey: string | undefined;

  function read(): ReadResult {
    try {
      const r = readEditorState(findPinia(env.document));
      if (now() < graceUntil && r.status === "unsupported" && r.reason !== "version-untested") return { status: "loading" };
      if (now() >= graceUntil && r.status === "loading") return { status: "unsupported", reason: "shape-changed" };
      return r;
    } catch {
      return { status: "unsupported", reason: "shape-changed" };
    }
  }

  function post(result: ReadResult): void {
    const payload: BridgeSnapshot = { type: "snapshot", result };
    const msg: BridgeEnvelope<BridgeSnapshot> = { channel: BRIDGE_CHANNEL, from: "page", payload };
    env.postMessage(msg, env.location.origin);
  }

  function tick(): void {
    const href = env.location.href;
    if (href !== lastHref) {
      lastHref = href;
      graceUntil = now() + graceMs;
      lastKey = undefined;
    }
    if (!isEditorUrl(href)) return;
    const result = read();
    const key = JSON.stringify(result);
    if (key === lastKey) return;
    lastKey = key;
    post(result);
  }

  function onMessage(e: MessageEvent): void {
    // Only our own window, only our own origin, only our channel.
    if (e.source !== (env as unknown) || e.origin !== env.location.origin) return;
    const d = e.data as { channel?: unknown; from?: unknown; payload?: { type?: unknown } } | null;
    if (!d || d.channel !== BRIDGE_CHANNEL || d.from !== "content" || d.payload?.type !== "request") return;
    lastKey = undefined; // repost the current state even if it did not change
    tick();
  }

  env.addEventListener("message", onMessage);
  const timer = setInterval(tick, pollMs);
  tick();
  return {
    tick,
    stop() {
      clearInterval(timer);
      env.removeEventListener("message", onMessage);
    },
  };
}
