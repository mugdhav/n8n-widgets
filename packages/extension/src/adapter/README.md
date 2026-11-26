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
