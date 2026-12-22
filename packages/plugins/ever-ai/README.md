# @ever-works/ever-ai-plugin

**Ever AI**: an Ever Works AI provider whose answers come from Ever Platform and are paid for in the credits of
the organization that connected the installation there. It has no API key field: it uses the installation's Ever
Connect credential. Whenever Ever AI cannot answer, the installation's own AI providers answer instead, so Ever AI
never stops the software.

## Plugin metadata

| Field        | Value                                                    |
| ------------ | -------------------------------------------------------- |
| ID           | `ever-ai`                                                |
| Category     | `ai-provider`                                            |
| Capabilities | `ai-provider`                                            |
| Distribution | `core` (it needs the API's Ever Connect service)         |
| Built-in     | yes                                                      |
| Auto-enable  | no                                                       |
| Listed       | only while the installation is connected and switched on |

## How a request travels

```
AI facade ──LangChain──▶ Ever AI transport ──▶ EverAiService (apps/api) ──▶ POST <platform>/v1/ai/chat/completions
              (fetch)     (this plugin:            (instance token,               (Ever Platform: consent, credits,
                           prepares the body)       remembered refusals)           the model)
```

- The plugin never reaches the network itself: its transport hands the prepared request to the host's
  `everAi` service (`PluginContext.services.everAi`, given to this plugin only): four bound functions in a frozen
  object (`status`, `send`, `refused`, `notAnswered`). The instance token and the connect key's signer stay in the
  API service and are not reachable from plugin code.
- The body is built from an allow-list (`EVER_AI_REQUEST_FIELDS` in `@ever-works/contracts`, re-exported by
  `src/request.ts`: `model`, `messages`, `temperature`, `max_tokens`, `response_format`, `tool_choice`, `tools`,
  `stop`, `stream`, plus `stream_options.include_usage`): nothing else a client sets (`user`, `metadata`, `store`, ...)
  is sent. The host checks the body against the same list before it sends, and sends with the `fetch` it captured when
  it was made, so in-process code that wraps `globalThis.fetch` later never sees the token.
- The body is brought within what Ever Platform accepts before it is sent (`src/request.ts`): no `seed`,
  penalties, `logprobs`, `reasoning_effort`, `parallel_tool_calls: false` or `top_p` other than 1; `n` is 1;
  `max_tokens` at most 4096; image and audio parts become a short note; a temperature only when the caller set one.
- A tool's parameters or an answer schema over 64 KiB or 32 levels deep is not sent: that request goes to the own
  keys.
- Every request asks Ever Platform for a stream with its usage chunk (`stream_options.include_usage`): a whole
  answer has a shorter time there (85 s) and sends nothing until it is done, where a stream is kept open by
  keep-alives for the call's whole budget. For a caller that wants a whole answer (chat, `askJson`), the transport
  reads the stream to its end (within 180 s) and hands back the whole answer: text, tool calls, the model's refusal,
  finish reason and usage (`src/answer.ts`).
- The credits Ever Platform debited (`usage.credits`) are recorded as paid by Ever Platform, with no debit of the
  local credit ledger.

## When Ever AI does not answer

Every answer other than a success (but `429 credits_held`, below) becomes one refusal no client retries, and the AI
facade falls back to the installation's own providers (`src/refusal.ts`):

| Ever Platform answers                                                                       | Reason                 | For how long                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `402 free_credits_daily_limit` (a daily free-credit allowance used up)                      | `free_daily_limit`     | until it starts again (`error.resets_at`, else midnight UTC); without `resets_at` (free credits do not pay there) for a while |
| `402`, or the code `credits_exhausted`                                                      | `credits_exhausted`    | for a while                                                                                                                   |
| `403 integration_disabled`, `integration_revoked`, `denied_by_policy`                       | `not_consented`        | for a while                                                                                                                   |
| `403 installation_not_connected`, `instance_pending_approval`                               | `not_connected`        | for a while                                                                                                                   |
| any other `403`                                                                             | `refused`              | for a while                                                                                                                   |
| `404` (`module_disabled`)                                                                   | `not_offered`          | for a while                                                                                                                   |
| `429 unbilled_daily_limit` (whole answers past their time, unbilled, reached the day's cap) | `unbilled_daily_limit` | until `error.resets_at`, else midnight UTC (not expected: Ever AI always streams)                                             |
| `503 ai_misconfigured` (a model price missing on Ever Platform's side)                      | `misconfigured`        | 15 minutes; Settings says Ever AI is unavailable                                                                              |
| `429` (a cool-down or a rate, Ever Platform's or the installation's)                        | `cooling_down`         | until its `Retry-After`, at most 5 minutes (1 minute without one); nothing is sent meanwhile                                  |
| `503` (overloaded, the model not available, credits not debitable)                          | `busy`                 | until its `Retry-After`, at most 5 minutes (1 minute without one); nothing is sent meanwhile                                  |
| another `5xx`, or no answer                                                                 | `unreachable`          | for a while                                                                                                                   |
| `401` again after one new token (the host retries once)                                     | `credential_refused`   | 10 minutes                                                                                                                    |
| `400 unsupported_by_model`, `504 model_timeout` (nothing debited), any other `4xx`          | `refused`              | this request only                                                                                                             |

A call Ever Platform had started and debits is never answered by the own keys as well (it would be paid twice): a
`502` or `504`, or an error in the stream, with `error.credits`, or a stream cut before its end. A stream error that
debits nothing (`unsupported_by_model`, no `error.credits`) is a refusal: before the answer starts (a first chunk with
only the role is held back) the own keys answer it; after part of the answer it fails, noted as not debited. The
plugin throws `EverAiFailedError` instead, which the facade does not fall back on (nor escalate to a bigger model) and
records as a usage row of its own: the credits debited (`error.credits`, else the cost noted as unknown), outcome
`failed`. The host is told of every request Ever AI did not answer, and Settings → Ever Platform shows the last one.

`429 credits_held` (ever-co/platform#494) is not a refusal: the organization's own Ever AI calls in flight hold the
credits this request needs, so it has them. The transport sends the same request again after its `Retry-After` (5 s
from Ever Platform; 1 to 10 s kept, 5 s without one), at most `EVER_AI_CREDITS_HELD_RETRIES` (3) times. Still held, it
throws `EverAiFailedError` with `debited: false`: not sent to the own keys, no usage row, no escalation, nothing
remembered, and Settings says no credits need to be added (`402 credits_exhausted` stays the only "no credits" answer).

The own provider that answers instead is chosen in an explicit order, never the registry's: the one
`EVER_AI_FALLBACK_PROVIDER` names (a plugin id, set on the API), else the Work's active AI provider, else the one marked
default for AI, else the first by plugin id; each only when it is enabled for the user or Work.

"For a while" is set by the API (`EVER_AI_REMEMBER_MS` in `apps/api/src/ever-connect/ever-ai/ever-ai.service.ts`):
the next requests go straight to the own keys until it ends or the connection changes. While it holds a reason, the
host answers itself, marked `x-ever-ai-host-answer` (`EVER_AI_HOST_ANSWER_HEADER`): the plugin reads the reason but does
not tell it back, so the host's own answer never renews the hold.

Settings → Ever Platform shows why Ever AI is not in use. When the organization that connected the installation has
no Organization of this installation linked to it, there is nothing to consent on yet (`no_payer_link`, from the
states, never by sending a prompt): Settings says to link an Organization to it first, and Ever AI stays off.

## Turn it on

1. Connect the installation to Ever Platform (`docs/ever-platform/connection.md`).
2. Set `EVER_CONNECT_EVER_AI_ENABLED=true` on the API (off by default).
3. An owner or admin of the organization that connected the installation enables "Hosted chat completions"
   (`hosted_models`) for that organization's link on Ever Platform. The organization must have an Organization of
   this installation linked to it first (Settings → Ever Platform → Organization link).
4. An admin of this installation (a platform admin) enables the Ever AI provider; no other user can. The consent
   covers every request this installation sends, whatever the organization or user here that sends it, all paid
   from the connecting organization's credits.

## Limits (today)

- Constrained calls (a JSON answer format, a forced tool call, stop sequences, strict tools) are passed on as
  asked; Ever Platform meets them in code, not yet verified live.
- Text only, one answer per request, at most 4096 tokens per answer.
- Only the API process has the `everAi` service; the Trigger.dev worker does not, so jobs there use the own keys.
- The pipeline falls back only when Ever AI is unavailable before a run starts, not in the middle of one.
- No credit balance is shown: Ever Platform has no balance read for installations yet.
- A call that runs out of Ever Platform's time is answered `504 model_timeout` (in the stream); when nothing was
  debited, that request goes to the own keys.
- Credits bought while a daily free-credit allowance is used up are not noticed here: Ever AI is used again at the reset,
  at a connection change, or when the API restarts.
