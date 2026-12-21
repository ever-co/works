# Protected answer storage

This directory contains a server-side storage adapter and a removal job. Nothing imports them at startup. There is no chat route, event subscription, timer, display component or model call here. The switch alone cannot enable a live feature.

## Storage boundary

Use the existing member's private conversation. Only a sent, system-authored assistant message containing exactly `DISPLAY_ONLY_CONTEXT` can anchor an answer. The conversation and message must both match the tenant and organization. The conversation must belong to this user and have no other participants, agent or work context. A normal message, an attachment, a reply or a shared thread cannot serve as a placeholder.

The marker on the ordinary message replaces a separate `usedEverSi` column. The additive table stores a single encrypted bundle per message, including the answer, request IDs, result kinds, result data types and result bodies. This avoids separate result and answer writes. A bundle stores at most 32 results and 46,000 bytes of encoded plaintext. A withdrawal affecting any result retires the whole answer and all of its evidence together, including otherwise permitted results in that answer. Separate messages retain their own grants.

The database can examine the scope, timestamps and grant history without decrypting an answer. The encrypted copy binds the answer to that same message, scope, creation time and grant history. Removal clears the ciphertext, grant history and next check time in one update. The row retains only its keys, creation time and a fixed removal code. A retired message cannot be reused. Deleting the parent message also removes its associated storage through the foreign key.

## Host contract

- Only construct `ProtectedResults` in a trusted server module. The exact opt-in is `EVER_WORKS_SI_CHAT_ENABLED=true`. The host must supply the existing encryption service with a key. Plaintext fallback is refused.
- Authorize the session and derive tenant, organization and member IDs on the server for every request. Load the placeholder through the protected chat path. Keep ordinary history, exports, tools, agent runs and model inputs separate from the decrypted view.
- Supply current membership, active tie and individual data-type grants through `CurrentAuthority`. Each must have a positive, durable epoch that changes on withdrawal and reinstatement. A send-choices version alone cannot prove continuity. Return `null` only for confirmed loss of access. Throw on uncertainty or outage. Reads then fail closed and the job can retry.
- Call `begin` before generation. Supply only authorized, organization-filtered results and their complete data types from a verified server response to the returned save function. Never accept user-specified grant epochs, result labels or payloads. Treat any failed save as unavailable and reconcile the existing message before retrying.
- Render `read` only to the authenticated owner. It returns a display-only envelope. A data-type removal code is intended for the localized line `Removed: it used <data type>, which Ever SI no longer sends to Ever Works`. Use a generic access notice for `access`. Never insert previous answer text, request IDs or exception details into a notice.

## Removal and outstanding integration

Call `sendChoicesChanged`, `tieEnded` and `memberLeft` after the corresponding change commits. Events only request a recheck. The current authority decides which results are retired. Run `catchUp` for every organization with retained rows, including ended ties. Schedule it at most halfway through the configured removal window, allowing time for the scan to finish. The window defaults to 60 minutes and accepts 5 through 60 minutes via `EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN`. Each successful check makes the row due again at the half-window. Retry pending checks and monitor completion and backlog without content.

The production authority, durable epochs, protected placeholder writer, API guards, event handlers, scheduler, export checks and localized notices still need integration. The in-memory SQLite tests use a synthetic clock and minimal parent tables. PostgreSQL, MySQL and the operational removal deadline remain unverified.
