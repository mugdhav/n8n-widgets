# Template node inventory

This file is source material for `docs/examples/` (W4-D). It describes the original templates. The look-alikes keep the same node types and topology. Expected estimates use `fixtures/test-profile.json` and `fixtures/test-prices.json`, so they are test values, not real-world ones.

## 1. Timed email-verified quiz (20409, Mugdha Vairagade)

File: `20409-timed-quiz.json` (verbatim). 41 nodes, 8 of them sticky notes.

| Type | Version | Count | Rule (time / cost) |
|---|---|---|---|
| n8n-nodes-base.formTrigger | 2.6 | 1 (`Entry Form1`) | trigger 0 / free |
| n8n-nodes-base.manualTrigger | 1 | 1 (`Run Once To Create Tables`) | trigger 0 / free |
| n8n-nodes-base.code | 2 | 8 | fixed / free |
| n8n-nodes-base.dataTable | 1.1 | 12 | fixed / free |
| n8n-nodes-base.if | 2.3 | 6 | fixed, exclusive branches / free |
| n8n-nodes-base.emailSend (SMTP credential) | 2.1 | 1 (`Send Code Email`) | fixed, `onError: continueErrorOutput` so its 2 outputs are exclusive / **plan-based** |
| n8n-nodes-base.form | 2.5 | 3: `Code Form` is a page, `Error Page` and `Result Form1` are completion pages | page = **human-in-the-loop** (max unbounded); completion = fixed / free |
| n8n-nodes-base.wait | 1.1 | 1 (`Quiz Form1`, `resume: form`, `limitWaitTime: true`, `resumeAmount` is an expression, `resumeUnit: seconds`) | **human-in-the-loop**, limit is unresolved, so max is unbounded and the node is flagged `expression-unresolved` / free |
| n8n-nodes-base.stickyNote | 1 | 8 | ignored |

Connections:

- **Two roots.**
  - `Run Once To Create Tables` → `Create quiz_codes` → `Create quiz_results`: a one-time setup row.
  - `Entry Form1` → `Prepare Entry` → `Get Results` → `Get Codes` → `Get Hour Codes` → `Check Request` → `Send Code?`: the main flow, which continues below.
- `Send Code?`:
  - true → `Send Code Email`.
    - Success → `Log Code` → `Code Form`.
    - Error output → `Send Failed` → `Error Page`.
  - false → `Rejected?`.
    - true → `Error Page`.
    - false → `Code Form`.
- `Code Form` → `Get Codes Fresh` → `Get Results Fresh` → `Verify Code`.
- `Verify Code` fans out in parallel to `Has Code Row?` and `Code OK?`.
  - `Has Code Row?`: true → `Update Code Row`. The false output is unconnected.
  - `Code OK?`:
    - true → `Start Participant` → `Get Questions1` → `Pick Questions1` → `Quiz Form1` → `Score Answers1` → `Save Result1` → `Page Waiting?`. Then `Page Waiting?` true → `Result Form1`, and its false output is unconnected.
    - false → `Can Retry?`.
      - true → `Retry Notice` → `Code Form`. This is a **cycle without a Loop node**: a wrong code sends the participant back to the code page.
      - false → `Verify Error` → `Error Page`.

Features exercised:

| Feature | Present |
|---|---|
| Wait | 1, form resume with an expression time limit |
| IF | 6, two with an unconnected output |
| Loop | none, but there is one retry back-edge |
| LLM | none |
| HTTP hosts | none |
| Other | multiple roots, `executeOnce` and `alwaysOutputData` on dataTable reads, an error output |

Expected (test tables): time min 800 ms, max unbounded. The min path is the "rejected" branch to the error page. Cost $0, with `Send Code Email` flagged plan-based.

## 2. Landing page analysis with OpenAI (3100, Not Another Marketer)

File: `3100-lookalike-landing-page-review.json` (look-alike). 4 nodes.

| Type | Version | Original name | Look-alike name | Rule |
|---|---|---|---|---|
| n8n-nodes-base.formTrigger | 2.2 | Landing Page Url | Page URL Form | trigger 0 / free |
| n8n-nodes-base.httpRequest | 4.2 | Scrape Website | Fetch Page | 300 / timeout; URL is fully an expression (the user's URL), so the host is **unknown** and the node is excluded from cost |
| @n8n/n8n-nodes-langchain.agent | 2.2 | AI Agent | Review Agent | 500 / 30000; `promptType: define`; `text` is a long static prompt ending in `{{ $json.data }}` (the scraped HTML), so it is **static-text-only**; `options.systemMessage` "You are a helpful assistant" |
| @n8n/n8n-nodes-langchain.lmChatOpenAi | 1.2 | OpenAI Chat Model | OpenAI Chat Model | sub-node via `ai_languageModel`; the original uses model id `gpt-5.6-sol` with `reasoningEffort: high` and no max tokens; the look-alike uses `gpt-4o-mini` with `options: {}` |

Connections: form → HTTP → agent, with the model attached to the agent by `ai_languageModel`. It is linear, with no branches.

Features exercised:

| Feature | Present |
|---|---|
| Wait, IF, Loop | none |
| LLM | 1 (OpenAI, perToken, static text only) |
| HTTP hosts | 1 (unknown: user-supplied URL) |

Expected (test tables):

- Time: 800 to 40000 ms.
- Cost: $0.000128 to $0.008318, incomplete (unknown host).
- Max output tokens fall back to `defaultMaxOutputTokens` 4096.

## 3. Email header IP reputation and spoofing check (2677, Angel Menendez)

File: `2677-lookalike-email-header-ip-check.json` (look-alike). The original has 40 nodes, 7 of them sticky notes. The look-alike has 33 nodes and no sticky notes.

| Type | Version | Count | Rule |
|---|---|---|---|
| n8n-nodes-base.webhook (`responseMode: responseNode`) | 2 | 1 | trigger 0 / free |
| n8n-nodes-base.gmailTrigger (gmailOAuth2 credential, **disabled**) | 1.2 | 1 | 0, `disabled` / 0, `disabled` (not plan-based while disabled) |
| n8n-nodes-base.set | 3.4 | 14 | fixed / free |
| n8n-nodes-base.code | 2 | 4 | fixed / free |
| n8n-nodes-base.if | 2.2 | 5 | fixed, exclusive / free |
| n8n-nodes-base.limit (`keep: lastItems`) | 1 | 1 | fixed / free |
| n8n-nodes-base.httpRequest | 4.2 | 2 | 300 / 10000 each |
| n8n-nodes-base.noOp | 1 | 1 | fixed / free |
| n8n-nodes-base.aggregate | 1 | 2 | fixed / free |
| n8n-nodes-base.merge (`numberInputs: 3`) | 3 | 1 | fixed / free |
| n8n-nodes-base.respondToWebhook | 1.1 | 1 | fixed / free |

HTTP hosts:

- `ipqualityscore.com`: GET `https://ipqualityscore.com/api/json/ip/<key>/{{ ip }}?strictness=1...`. The host is literal and the price is **perCall**. The original has a real-looking key in the URL; the look-alike uses `YOUR_API_KEY`.
- `ip-api.com`: GET `http://ip-api.com/json/{{ ip }}`. It is a free tier, so it is **plan-based**.

Connections:

1. **Two roots.**
   - Webhook → set headers from the body.
   - Disabled Gmail Trigger → set headers from Gmail.
   - Both meet at one Set (`Set Headers` / `Normalize Headers`).
2. → Code (pull `received` lines) → Limit (last item) → Set (extract sender IP) → IF `IP found?`.
3. `IP found?`:
   - true → IPQS → ip-api, run in sequence.
   - false → NoOp (`Skip IP Check` / `No IP Path`).
   - Both reach IF `Authentication-Results present?`.
4. `Authentication-Results present?`:
   - true → Code → Set → Set → Set (`Format Output` / `Final Output`) → Respond to Webhook.
   - false fans out **in parallel** to three IFs:
     - SPF: true → Code → Aggregate → Set. False → Set.
     - DKIM: true → Set. False → Set.
     - DMARC: true → Code → Set. False → Set.
5. All three IFs feed a 3-input Merge → Aggregate → Set → `Final Output` → Respond.

Features exercised:

| Feature | Present |
|---|---|
| Wait, Loop, LLM | none |
| IF | 5 |
| Parallel | a parallel fan-out on a single IF output, and a 3-input merge |
| HTTP hosts | 2 (one perCall, one plan-based) |
| Other | a disabled root |

Expected (test tables):

- Time: 1300 to 36000 ms. The min path skips the IP lookups and takes the Authentication-Results branch. The critical path runs both lookups and then the SPF branch.
- Cost: $0 to $0.001. IP-API Lookup is flagged plan-based.
