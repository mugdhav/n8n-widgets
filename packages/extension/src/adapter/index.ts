// Author: Mugdha Vairagade
/**
 * n8n adapter.
 *
 * ALL n8n coupling goes here, and nowhere else in the extension:
 * - public API (`/api/v1/workflows/:id`) and internal `/rest` calls,
 * - the live-edit path (W3-B, done): `page-reader.ts` reads the Pinia stores of the Vue app on `#app`
 *   from a MAIN-world script; `bridge-client.ts` receives its snapshots in the content script,
 * - canvas DOM selectors and transforms for node badges,
 * - provider detection from node type and credential type/name (never credential values).
 *
 * The rest of the extension consumes only `@n8n-est/core` types (`N8nWorkflow`, `EstimateResult`).
 * Provider detection: W2-C (`providers.ts`). API / live-edit paths: W3-A / W3-B.
 */
export {
  ANTHROPIC_CHAT_MODEL_DEFAULTS,
  BUILTIN_SHORT_NAMES,
  OPENAI_CHAT_MODEL_DEFAULT_3X,
  detectProvider,
  hostCandidates,
  isTriggerType,
  normaliseAnthropic,
  normaliseOpenAi,
  parseHost,
  type DetectOptions,
  type ProviderKind,
  type ProviderMatch,
} from "./providers";
export {
  BRIDGE_CHANNEL,
  classifyVersion,
  toWorkflow,
  unsupportedText,
  type ReadResult,
  type Support,
  type UnsupportedReason,
  type UnsupportedText,
  type WireWorkflow,
} from "./wire";
export { readEditorState } from "./read-editor";
export { createBridgeClient, type BridgeClient, type ClientEnv } from "./bridge-client";
// The page-context half (`page-reader.ts`) is imported directly by the MAIN-world entrypoint so
// that it does not pull zod or the content-script code into the page.
