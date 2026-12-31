# Protected answer storage

This directory contains a server-side storage adapter and a removal job. Nothing imports them at startup. There is no chat route, event subscription, timer, display component or model call here. The switch alone cannot enable a live feature.

## Schema rollout

The migration is independent of the runtime switch. Normal API boot with migrations enabled and schema synchronization off discovers the compiled migration, even when chat is off. It creates the result table, its primary key, three indexes and a cascading foreign key. It requires the existing conversation message table and its ID column. Missing either stops migration-enabled startup. The migration does not rewrite existing messages. Reverting it drops the table while it is empty and refuses once it holds a row, so stored answers and removal notices are never lost.

A synchronization-only installation skips this migration. It has no result entity to synchronize. Verify that the table exists and the migration completed before connecting any runtime entry point.

## Storage boundary

Use the existing member's private conversation. Only a sent, system-authored assistant message containing exactly `DISPLAY_ONLY_CONTEXT` can anchor an answer. The conversation and message must both match the tenant and organization. The conversation must belong to this user and have no other participants, agent or work context. A normal message, an attachment, a reply or a shared thread cannot serve as a placeholder.

The marker on the ordinary message replaces a separate `usedEverSi` column. The additive table stores a single encrypted bundle per message, including the answer, request IDs, result kinds, result data types and result bodies. This avoids separate result and answer writes. A bundle stores at most 32 results and 46,000 bytes of encoded plaintext. The current encryption envelope uses at most 61,381 bytes for that input. A separate 64,000-byte limit rejects oversized envelopes. A withdrawal affecting any result retires the whole answer and all of its evidence together, including otherwise permitted results in that answer. Separate messages retain their own grants.

The database can examine the scope, timestamps and grant history without decrypting an answer. The encrypted copy binds the answer to that same message, scope, creation time and grant history. Removal clears the ciphertext, grant history and next check time in one update. The row retains only its keys, creation time and a fixed removal code. A retired message cannot be reused. Deleting the parent message also removes its associated storage through the foreign key.

## Host contract

- Only construct `ProtectedResults` in a trusted server module. The exact opt-in is `EVER_WORKS_SI_CHAT_ENABLED=true`. The host must supply the existing encryption service with a key. Plaintext fallback is refused.
- Authorize the session and derive tenant, organization and member IDs on the server for every request. Load the placeholder through the protected chat path. Keep ordinary history, exports, tools, agent runs and model inputs separate from the decrypted view.
- Supply current membership, active tie and individual data-type grants through `CurrentAuthority`. Each must have a positive, durable epoch that changes on withdrawal and reinstatement. A send-choices version alone cannot prove continuity. Return `null` only for confirmed loss of access. Throw on uncertainty or outage. Reads then fail closed and the job can retry. If the private conversation or message has independently lost its scope, the job can retire that bundle even when the former authority is unavailable.
- Call `begin` before generation. Supply only authorized, organization-filtered results and their complete data types from a verified server response to the returned save function. Never accept user-specified grant epochs, result labels or payloads. Treat any failed save as unavailable and reconcile the existing message before retrying. Duplicate and missing-parent conflicts report unavailability. `ProtectedResultStorageError` indicates another insert failure for operational monitoring. Never expose driver errors or retry a generation on this signal.
- Treat `read` as a potentially mutating operation. It can retire a withdrawn answer or corrupt grant history. Never cache or replay decrypted content. Render only to the authenticated owner. It returns a display-only envelope. A data-type removal code is intended for the localized line `Removed: it used <data type>, which Ever SI no longer sends to Ever Works`. Use a generic access notice for `access`. Never insert previous answer text, request IDs or exception details into a notice.

## Removal and outstanding integration

Call `sendChoicesChanged`, `tieEnded` and `memberLeft` after the corresponding change commits. The first two hooks keep distinct event names and share one organization-wide check. Events only request a recheck. The current authority decides which results are retired.

Use `catchUpAll()` for the periodic server job. It checks due rows in the result table across all tenants and organizations, including ended ties and records whose parents lost their organization. It never needs a list of active organizations. Its authority callback must resolve each row's exact tenant, organization and member. Use `catchUp(scope)` only for a separate, scoped recheck. Keep both hooks private to the trusted host.

A stalled authority read must leave time for other rows. A sweep divides half its check interval
among its 100 possible reads, giving each 750 ms at the five-minute setting and nine seconds at
sixty minutes. Sweeps pass an optional `AbortSignal` to
`CurrentAuthority`. Forward it to the underlying lookup and stop work on abort. The budget
covers the entire lookup, including any retries. A timeout alone leaves
the row pending with its old due time. A late reply cannot update it. Independent proof that the
parent was detached still permits retirement. Reads outside the sweep keep their existing behavior.
Budget separately for database work and enough passes to cover the full backlog.

Schedule a fresh pass at most halfway through the configured removal window, allowing time for the scan to finish. The window defaults to 60 minutes and accepts 5 through 60 minutes via `EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN`. A positive check sets the next due time half a window from the start of the check. If the clock moves backwards during the check or the result arrives at or after that deadline, the check stays pending for retry and the previous due time is preserved. Confirmed withdrawal still retires the answer. Each call checks at most 100 records.

Persist a returned `next` checkpoint in private job state and pass it to the same hook and scope until no checkpoint remains. The all-tenant pass retains the original due cutoff through restarts. Continue past pending checks, then retry pending checks from the beginning with a fresh pass. Never take a checkpoint from an event or request. Never publish or log one. Start a fresh scan for a new event.

If a checkpoint is lost or rejected, the host must discard it and restart the full pass from the beginning. For example, a clock setback can put a saved cutoff in the future. Once the clock is valid, call `catchUpAll()` without a checkpoint to obtain a new cutoff and revisit earlier due rows. Never edit the saved cutoff or reuse the old position. If the fresh pass also fails, report the failed attempt and retry with backoff. Keep the job scheduled and monitor completion and backlog without content.

The stored grant history must match the canonical text bound inside the encrypted answer. A format change requires an explicit migration. Missing or malformed history retires the bundle with a generic notice. A lost update is a safe no-op only after confirming another check cleared the payload. Any inconsistent outcome remains unavailable.

The production authority, durable epochs, protected placeholder writer, API guards, event handlers, scheduler, export checks and localized notices still need integration. The current Company SI response carries only a source, record ID and observation time per evidence item. Neither that list nor a receipt proves continuous membership, source availability or grant history. Keep its existing live authorization probe. Do not persist these responses through this adapter. Before integrating any source with independently retractable records, require an authoritative recheck for each record, including edits and expiry.

## Conversation retention

`RetentionJob` is a private, unregistered transaction for a single verified Ever SI chat conversation. No scheduler, endpoint or policy writer uses it. Expiring a conversation deletes the parent and relies on the message, participant and protected result foreign keys to cascade in that transaction. It fails on incomplete cleanup. A notice and an active answer share that lifetime. The independent removal sweep still retires withdrawn answers sooner.

The operator limit `EVER_WORKS_SI_CHAT_RETENTION_D` defaults to 365 days and accepts integers from 1 through 730. The factory needs the exact feature switch, a transaction-bound owner and a warning callback. Invalid limits disable this job and report the key alone. The boot owner must still validate all chat settings together before enabling any feature.

Only a private server inventory may nominate a target with its exact tenant, organization, member, conversation, effective days and policy version. The host must independently verify that this is a dedicated Ever SI chat conversation and lock ownership, policy and any applicable deletion restrictions until commit. Supply `deletionAllowed` only when all checks permit deletion. Return no decision if uncertain. An organization setting must be an authorized shorter duration or explicit null to inherit. A result, a direct thread, a display marker or the target itself cannot authorize deletion.

The job checks both the conversation's last message time and all stored message times. Both must be strictly older than the cutoff. A recent append protects the thread even before its activity summary changes. Missing times, mismatched children, non-private threads and unsent messages keep the conversation. Use the existing UTC timestamp convention. PostgreSQL requires enforced parent keys and coordinated writers. Serialize access to a dedicated SQLite connection while the transaction runs. Retry contention from fresh inventory. Never send a job target or a policy error to an external caller.

The real inventory and locked policy reader, owner or administrator settings, boot validation, daily scheduling, export, account cleanup and run and call retention remain host work. This job is unavailable on unverified drivers, including MySQL.

## Driver checks

Run the API Jest suites under `ever-connect/si-chat`. Include both `protected-results.spec.ts` for storage and `protected-sweep.spec.ts` for removal and restart behavior. SQLite runs in memory. The database test uses minimal parent tables on SQLite and creates the three PostgreSQL parent tables from the registered Works entity metadata. It replays the migration on a populated table, checks the three indexes and the foreign key, and covers competing writes and removals.

PostgreSQL is optional. Only run it on a fresh isolated loopback cluster with synthetic data. Provision an unprivileged login named `works_result_` followed by 16 random lowercase hexadecimal characters. Create a database and an empty schema of that name, give the login ownership of just the schema and set its search path to that schema. The role needs LOGIN and NOINHERIT with no elevated privileges. Supply `WORKS_RESULT_TEST_PORT`, `WORKS_RESULT_TEST_USER` and `WORKS_RESULT_TEST_PASSWORD` (64 random lowercase hexadecimal characters). The test has no host or connection URL setting. It creates fixtures in that empty schema and leaves them in the disposable cluster. It makes no changes to a shared database.

The tests cover SQLite and a disposable PostgreSQL 19 server. MySQL and the operational removal deadline remain unverified.
