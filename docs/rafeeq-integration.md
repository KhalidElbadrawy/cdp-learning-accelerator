# Connecting Rafeeq to your own LLM

Rafeeq is the CDP Learning Accelerator's AI assistant. It suggests improvements on seven cards across
the tool, and users accept or dismiss every suggestion. This guide is for the team that connects
Rafeeq to the organisation's own language model.

## How it fits together

```
Browser ──► web server (server.mjs) ──► AI connector (server/ai) ──► your LLM
            /api/rafeeq/json            anthropic | openai | off
            /api/rafeeq/chat
```

- The browser never talks to the model and never sees a key. It calls the web server only.
- The app writes every prompt and checks every answer (`js/engine/rafiq.js`). Answers that do not
  match the expected structure are dropped before they reach the screen, so a weak answer cannot
  change anything.
- The connector only carries text to and from a model. Switching models never touches the rest of
  the app.

## Settings for an OpenAI-style endpoint

Set these environment variables on the server, then restart it.

| Variable | Required | Meaning |
|---|---|---|
| `RAFEEQ_PROVIDER` | yes | `openai` |
| `RAFEEQ_BASE_URL` | yes | API root, for example `https://llm.internal.example/v1`. Requests go to `<base>/chat/completions`. |
| `RAFEEQ_MODEL` | yes | Model or deployment name your gateway expects |
| `RAFEEQ_API_KEY` | if your gateway needs one | Sent as `Authorization: Bearer <key>` |
| `RAFEEQ_AUTH_HEADER` | no | Send the key in this header instead, for example `api-key` for Azure OpenAI |
| `RAFEEQ_JSON_MODE` | no | `1` adds `response_format: {"type":"json_object"}` to structured requests, if your server supports it (recommended where available) |
| `RAFEEQ_TIMEOUT_MS` | no | Per-request timeout, default 120000 |
| `RAFEEQ_MAX_TOKENS` | no | Default 4000 for chat, 8000 for structured answers |

Other values of `RAFEEQ_PROVIDER`: `anthropic` (Claude, needs `ANTHROPIC_API_KEY`; used on the demo)
and `off` (Rafeeq is hidden; the tool works fully without it).

General server settings: `RATE_LIMIT` (Rafeeq requests per user IP per 10 minutes, default 40) and
`ACCESS_CODE` (optional code users enter before Rafeeq answers).

## What the endpoint must support

- `POST /chat/completions` with `messages` using the `system`, `user` and `assistant` roles.
- Non-streaming replies in `choices[0].message.content`.
- Streaming replies as server-sent events (`data: {...}` lines with `choices[0].delta.content`,
  ending with `data: [DONE]`). Streaming is used by the chat feature, which is currently switched
  off in the interface but kept working.
- `finish_reason: "content_filter"` is shown to users as "Rafeeq could not help with that request".
- HTTP 429 is shown as "busy, try again"; 401 or 403 as a key problem for administrators.

## Model requirements

Five of the seven cards ask for a JSON answer in a stated structure, and the prompts can include a
few thousand words of initiative detail. Choose a model that follows formatting instructions
reliably and handles at least 16k tokens of context. Instruction-tuned models of roughly 30B
parameters or more usually do well; smaller models often fail the structured cards.

## Prove it works before switching on

Run the connection check from the project folder with your settings:

```
RAFEEQ_PROVIDER=openai RAFEEQ_BASE_URL=https://llm.internal.example/v1 RAFEEQ_MODEL=your-model \
RAFEEQ_API_KEY=... npm run rafeeq:check
```

It sends the real prompts for the structured cards plus a streamed chat answer, checks each answer
the way the app does, and prints PASS or FAIL per card. It exits with code 0 only when everything
passes. "0 usable suggestions" on a card is not a failure: it means the model found nothing to
change for the sample initiative.

## The Rafeeq features

| Card | Screen | Answer |
|---|---|---|
| Sharpen the business needs | Business Needs | JSON: measurable outcomes, extra processes |
| Which personas does this platform affect? | Persona Selection | JSON: persona keys with reasons |
| Recommended levels | Proficiency Level | JSON: a level per capability domain |
| Second opinion on unsure rows | Classify | JSON: content type per activity |
| Match roles to personas | Map Personas | JSON: personas per platform role |
| Polish the wording | Learning Paths | JSON: narrative and unit titles |
| Design the lesson plan | Learning Paths | JSON: lessons per unit |
| Ask Rafeeq (chat, currently hidden) | Any | Streamed text |

The exact wording and expected structure of each prompt are in `js/engine/rafiq.js` (functions
ending in `Prompt`, each checked by the matching `check` function).

## Data sent to the model

Platform name, business outcomes and processes, chosen personas and their levels, activity names
with their process and role, selected learning modes, and learning-path unit titles. No user names,
passwords or contact details are sent. On premises, this data goes only to the endpoint you
configure.

## Adding a different kind of connector

If your model does not offer an OpenAI-style API, add a file to `server/ai/` that exports a provider
with two functions, following `server/ai/openai.mjs`:

- `json({ system, prompt, signal })` returns the model's reply text.
- `chat({ system, messages, signal, onText })` calls `onText(chunk)` as text arrives and returns the
  full text.

Throw errors with `code` set to `refused`, `rate_limited`, `server_key` or `unavailable`. Register the
provider in `server/ai/index.mjs`, then run `npm run rafeeq:check`.
