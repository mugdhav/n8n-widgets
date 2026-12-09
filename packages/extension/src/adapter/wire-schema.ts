// Author: Mugdha Vairagade
// Content-script side check of what the page-context reader sent. The page is not trusted:
// anything that does not match is dropped, and unknown fields are stripped (zod objects strip
// by default), so a credential reference can only ever come out as `{ name }`.
import { z } from "zod";
import type { ReadResult } from "./wire";
import { BRIDGE_CHANNEL, MAX_PIN_COUNT } from "./wire";

const credentialRef = z.object({ name: z.string().optional() });

const node = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  type: z.string().min(1),
  typeVersion: z.number().finite().optional(),
  position: z.tuple([z.number(), z.number()]).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  credentials: z.record(z.string(), credentialRef).optional(),
  disabled: z.boolean().optional(),
  retryOnFail: z.boolean().optional(),
  maxTries: z.number().optional(),
  waitBetweenTries: z.number().optional(),
  executeOnce: z.boolean().optional(),
  onError: z.string().optional(),
});

const target = z.object({ node: z.string(), type: z.string(), index: z.number() });
const connections = z.record(z.string(), z.record(z.string(), z.array(z.array(target).nullable())));

const workflow = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  nodes: z.array(node).max(5_000),
  connections,
  pinCounts: z.record(z.string(), z.number().int().min(0).max(MAX_PIN_COUNT)).optional(),
});

const reason = z.enum(["version-untested", "version-unreadable", "shape-changed", "no-editor-state"]);

const readResult = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    n8nVersion: z.string().min(1).max(64),
    support: z.enum(["primary", "best-effort"]),
    workflow: workflow,
  }),
  z.object({ status: z.literal("loading") }),
  z.object({ status: z.literal("unsupported"), reason, n8nVersion: z.string().max(64).optional() }),
]);

const envelope = z.object({
  channel: z.literal(BRIDGE_CHANNEL),
  from: z.enum(["page", "content"]),
  payload: z.unknown(),
});

const snapshot = z.object({ type: z.literal("snapshot"), result: readResult });
const request = z.object({ type: z.literal("request") });

export type ParsedEnvelope =
  | { from: "page"; payload: { type: "snapshot"; result: ReadResult } }
  | { from: "content"; payload: { type: "request" } };

/** Validate an untrusted `event.data`. Returns undefined for anything that is not a well-formed bridge message. */
export function parseEnvelope(data: unknown): ParsedEnvelope | undefined {
  const env = envelope.safeParse(data);
  if (!env.success) return undefined;
  if (env.data.from === "page") {
    const s = snapshot.safeParse(env.data.payload);
    return s.success ? { from: "page", payload: s.data as { type: "snapshot"; result: ReadResult } } : undefined;
  }
  const r = request.safeParse(env.data.payload);
  return r.success ? { from: "content", payload: r.data } : undefined;
}
