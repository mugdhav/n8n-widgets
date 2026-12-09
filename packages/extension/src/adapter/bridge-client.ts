// Author: Mugdha Vairagade
// Content-script half of the live-edit path: receives the page reader's snapshots over
// window.postMessage. Every message is checked (same window, same origin, our channel, valid
// shape) before it is used. Does nothing but listen and ask: no network, no storage.
import { parseEnvelope } from "./wire-schema";
import { BRIDGE_CHANNEL, type BridgeEnvelope, type BridgeRequest, type ReadResult } from "./wire";

export const REQUEST_RETRY_MS = 500;

/** The slice of `window` the client uses. Tests pass a fake. */
export interface ClientEnv {
  location: { origin: string };
  postMessage(message: unknown, targetOrigin: string): void;
  addEventListener(type: "message", listener: (e: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (e: MessageEvent) => void): void;
}

export interface BridgeClient {
  /** The most recent valid snapshot, if any arrived. */
  latest(): ReadResult | undefined;
  /** Resolves with the first snapshot, or undefined after `timeoutMs` (the page reader never answered). */
  waitForFirst(timeoutMs: number): Promise<ReadResult | undefined>;
  /** Called on every snapshot that differs from the previous one. */
  subscribe(cb: () => void): () => void;
  dispose(): void;
}

export function createBridgeClient(env: ClientEnv): BridgeClient {
  let latest: ReadResult | undefined;
  let lastKey: string | undefined;
  const listeners = new Set<() => void>();
  const waiters = new Set<(r: ReadResult) => void>();

  function request(): void {
    const msg: BridgeEnvelope<BridgeRequest> = { channel: BRIDGE_CHANNEL, from: "content", payload: { type: "request" } };
    env.postMessage(msg, env.location.origin);
  }

  function onMessage(e: MessageEvent): void {
    if (e.source !== (env as unknown) || e.origin !== env.location.origin) return;
    const parsed = parseEnvelope(e.data);
    if (!parsed || parsed.from !== "page") return;
    const result = parsed.payload.result;
    const key = JSON.stringify(result);
    if (key === lastKey) return;
    lastKey = key;
    latest = result;
    for (const w of [...waiters]) w(result);
    waiters.clear();
    for (const l of [...listeners]) l();
  }

  env.addEventListener("message", onMessage);
  // The page reader may have posted before we were listening, or may not be running yet:
  // ask now and keep asking until the first answer.
  request();
  const retry = setInterval(() => {
    if (latest) clearInterval(retry);
    else request();
  }, REQUEST_RETRY_MS);

  return {
    latest: () => latest,
    waitForFirst(timeoutMs) {
      if (latest) return Promise.resolve(latest);
      return new Promise((resolve) => {
        const done = (r: ReadResult | undefined) => {
          clearTimeout(t);
          waiters.delete(done as (r: ReadResult) => void);
          resolve(r);
        };
        const t = setTimeout(() => done(undefined), timeoutMs);
        waiters.add(done as (r: ReadResult) => void);
      });
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    dispose() {
      clearInterval(retry);
      env.removeEventListener("message", onMessage);
      listeners.clear();
      waiters.clear();
    },
  };
}
