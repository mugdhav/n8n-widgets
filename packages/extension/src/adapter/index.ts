// Author: Mugdha Vairagade
/**
 * n8n adapter.
 *
 * ALL n8n coupling goes here, and nowhere else in the extension:
 * - public API (`/api/v1/workflows/:id`) and internal `/rest` calls,
 * - the live-edit path (Pinia store read from the Vue app on `#app`, via an injected page script),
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
