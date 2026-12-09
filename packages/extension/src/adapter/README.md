# n8n adapter

All n8n coupling lives in this folder. The rest of the extension uses only `@n8n-est/core` types.

## Provider detection

`detectProvider(node, attachments?, opts?)` in `providers.ts` maps one n8n node to a pricing key.
It returns a `ProviderMatch`:

```ts
{ priceKey?: string; candidates?: string[]; kind: "llm" | "http" | "email" | "builtin" | "mcp" | "unknown";
  provider?: string; model?: string; host?: string; flags: Flag[] }
```

It reads only the node `type`, `typeVersion` and `parameters`. It never reads `node.credentials`, so no
credential id, name or secret can appear in the result. A test checks this with `JSON.stringify`.

It does not decide whether a price exists. The cost metric looks up `priceKey` and flags a missing entry.
Pass `opts.hasPrice` to pick the first HTTP host candidate that has a price.

| Node type | kind | priceKey | Notes |
|---|---|---|---|
| `@n8n/n8n-nodes-langchain.lmChatOpenAi` | llm | `openai:<model>` | `parameters.model`: string or resource locator `{ __rl, value, mode }`. Dated ids lose their date (`gpt-4o-2024-08-06` → `gpt-4o`). `ft:` models and a non-OpenAI `options.baseURL` get no key and the `unknown-price` flag. |
| `@n8n/n8n-nodes-langchain.lmChatOpenAi` / `lmChatAnthropic` with no `model` parameter | llm | the node default | n8n drops a parameter that equals the node default, so an absent `model` means the default. The result has `defaultModel: true`, and the cost note says "default model assumed". OpenAI (typeVersion 1 to 1.3): the default is not fixed by the typeVersion but by the n8n release (up to 2.4: gpt-4o-mini for v1 / v1.1, gpt-4.1-mini for v1.2 / v1.3; 2.5 to 3.5.4: gpt-5-mini; 3.5.5: gpt-6.1-terra). We assume the 3.x one, `OPENAI_CHAT_MODEL_DEFAULT_3X`, so it can be wrong on 2.x. Anthropic: by typeVersion only, v1.3 claude-sonnet-4-5, v1.4 and v1.5 claude-sonnet-4-6, v1.6+ claude-sonnet-5; v1 to v1.2 are not certain and stay `unknown-price`. A newer typeVersion than known also stays `unknown-price`. Source: n8n repo at tags n8n@2.0.0, 2.4.0, 2.5.0, 3.5.4, 3.5.5. |
| `@n8n/n8n-nodes-langchain.chat` (Chat node, was Respond to Chat) | builtin | `n8n:chat` | No external call. The seed has no `n8n:chat` entry; a builtin without a price entry is $0 with no flag. |
| `@n8n/n8n-nodes-langchain.openAi` | llm | `openai:<model>` | `parameters.modelId` (resource locator or string). |
| `@n8n/n8n-nodes-langchain.lmChatAnthropic` | llm | `anthropic:<model>` | `parameters.model`. `claude-sonnet-4-5-20250929` → `claude-sonnet-4-5`, `-latest` removed, `4.5` → `4-5`. |
| `@n8n/n8n-nodes-langchain.anthropic` | llm | `anthropic:<model>` | `parameters.modelId`, then `model`. |
| Other `@n8n/n8n-nodes-langchain.lm*` (OpenRouter, Ollama, ...) | llm | none | `unknown-price`. The provider comes from the type name. |
| `agent`, `agentTool`, `chainLlm`, `chainRetrievalQa`, `chainSummarization`, `informationExtractor`, `sentimentAnalysis`, `textClassifier` | llm | from the sub-node | Uses the first language-model node in `attachments`. With no model attached: `unknown-price`. |
| `n8n-nodes-base.httpRequest`, `httpRequestTool`, `@n8n/n8n-nodes-langchain.toolHttpRequest` | http | `host:<hostname>` | `candidates` lists the host, then its parent domains (`www.ipqualityscore.com`, then `ipqualityscore.com`). A `=` prefix without `{{` counts as static. An expression URL with a literal host (`=https://api.x.com/{{ … }}`) still resolves. Otherwise: `unknown-host` + `expression-unresolved`. |
| `@n8n/n8n-nodes-langchain.mcpClientTool`, `mcpClient` | mcp | `mcp:<endpoint host>` | `endpointUrl` (v1.1+) or `sseEndpoint` (v1). The user sets the per-call price. |
| `n8n-nodes-base.gmail`, `gmailTool` | email | `gmail:send` | Only for message send / reply / sendAndWait and thread reply. Defaults are message / send, because n8n leaves defaults out of the JSON. Other operations get no key. |
| `n8n-nodes-base.emailSend`, `emailSendTool` | email | `smtp:send` | send and sendAndWait. |
| Any trigger: a type ending in `Trigger` (case-insensitive, any package: `manualTrigger`, `scheduleTrigger`, `formTrigger`, `executeWorkflowTrigger`, `errorTrigger`, `n8nTrigger`, `gmailTrigger`, `chatTrigger`, ...), plus `n8n-nodes-base.webhook` and the legacy `start`, `cron`, `interval` | builtin | `n8n:trigger` | Checked first. Polling app triggers count too: n8n bills per execution, not per poll. `isTriggerType(type)` exposes the test. |
| `n8n-nodes-base.` form, dataTable, set, if, merge, wait, respondToWebhook, switch, code, noOp, stickyNote, executeWorkflow, splitInBatches, limit, aggregate, filter, sort, removeDuplicates, splitOut, summarize, dateTime, crypto, html, xml, markdown, compareDatasets, renameKeys, itemLists, stopAndError, executionData, convertToFile, extractFromFile, compression, readWriteFile, debugHelper, jwt, totp, executeCommand, function, functionItem, htmlExtract | builtin | `n8n:<short>` | e.g. `n8n:set`. Core nodes with no external call (`BUILTIN_SHORT_NAMES`). A test checks each key has a `free` entry in `packages/pricing/src/seed.json`. |
| anything else (app nodes we do not price, e.g. Slack, Google Sheets; community nodes) | unknown | none | `unknown-type`. |

An expression in a parameter that matters, such as the model or the URL host, adds
`expression-unresolved` and gives no key.

Sources for the type names and parameter shapes are cited at the top of `providers.ts`.

## Live workflow reader (W3-B)

The pill and panel estimate the workflow open in the n8n editor and update when it changes.

```
page (MAIN world)                         content script (isolated world)
n8n-reader.content.ts                     n8n.content/index.tsx
  page-reader.ts  -- window.postMessage --> bridge-client.ts --> LiveWorkflowSource --> estimator --> pill / panel
  read-editor.ts
```

- **Why a page script.** The content script cannot see the page's JavaScript. `entrypoints/n8n-reader.content.ts` is a
  `world: "MAIN"` content script (no inline script, no web-accessible resource). It finds `#app.__vue_app__`, takes
  `config.globalProperties.$pinia` and reads the stores. It has no network, storage or logging code.
- **Where the workflow is (n8n Cloud 3.5.5, inspected live 2026-12-10).** `root.versionCli` is the version string
  (`"3.5.5"`). `workflows.workflowId` is the open workflow's id. The store `workflowDocuments/<id>@latest` holds
  `workflowId`, `hydrated`, `name`, `allNodes[]`, `connectionsBySourceNode` and `pinnedDataByNodeName`. The reader picks the
  document whose `workflowId` matches. On a layout without document stores it falls back to `workflows.workflow`
  (`{ id, name, nodes, connections, pinData }`, the 2.x shape; best effort, only tested on a fixture).
  The shape of a node inside `allNodes` was not inspected live (the session expired first); it is read as the usual
  n8n node object and anything else is reported as `shape-changed`.
- **When it reads.** Every 250 ms on `/workflow/*` URLs only. It posts only when the reduced snapshot changed, so an
  unchanged workflow costs no message. It does not subscribe to store internals, so it does not depend on how a given n8n
  version mutates its stores. The estimator then recomputes after a 300 ms debounce.
- **What crosses the bridge** (`wire.ts`): node `id`, `name`, `type`, `typeVersion`, `position`, `parameters`, `disabled`,
  `retryOnFail`, `maxTries`, `waitBetweenTries`, `executeOnce`, `onError`; `credentials` as `{ <type>: { name } }` only (no id,
  no data); `connections`; the workflow `id` and `name`; and for pinned nodes only the item COUNT. Everything else is dropped.
  Parameter values under secret-looking keys (`authorization`, `apiKey`, `token`, `password`, `cookie`, ...), the value of
  a `{ name: "Authorization", value }` pair, and strings that look like `Bearer ...` or `Basic ...` are replaced with
  `[redacted]`. This is best effort for values a user typed straight into a parameter; credential values live in n8n's
  credential store and are never read.
- **Bridge checks.** One fixed channel, `n8n-run-estimator/v1`. Messages are posted to the page's own origin (never
  `"*"`). A receiver accepts a message only if `event.source` is its own window, `event.origin` is the page origin, the
  channel and direction match, and (content script side) the payload passes the zod schema in `wire-schema.ts`, which
  strips unknown fields. The page itself can forge messages, so the content script treats them as untrusted input.
- **States** (`ReadResult`): `ok` (with `n8nVersion` and `support`: `primary` for 3.x, `best-effort` for 2.x), `loading`
  (editor present, workflow not hydrated: shows nothing), `unsupported` with a reason:
  `version-untested` (version read but not 2.x or 3.x), `version-unreadable`, `shape-changed`, `no-editor-state`.
  For 15 s after a page load or navigation, "cannot read" is reported as `loading`, because the stores fill in late;
  a `loading` that lasts longer becomes `shape-changed`. `version-untested` is reported at once. In the unsupported states
  the pill reads "Not tested on this version" or "Could not read workflow", the panel explains it, and no estimate is kept.
  The reader never reports a version it did not read.
- **Dev fallback.** `MockWorkflowSource` (`estimator/source.ts`) is used only when the extension is built with
  `WXT_ESTIMATOR_SOURCE=mock`. Tests use it directly.
- **Tests.** `read-editor.test.ts` (fixtures shaped like the 3.5.5 stores, in `test-support.ts`), `wire.test.ts`,
  `bridge.test.ts` (reader, bridge and estimator on a fake window), and `packages/e2e/tests/editor-bridge.spec.ts`
  (real Chromium, fake editor page).
