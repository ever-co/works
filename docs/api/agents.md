---
id: agents
title: Agents API
sidebar_label: Agents
sidebar_position: 40
---

# Agents API

User-defined AI Agents — the surface introduced in PR [#1017](https://github.com/ever-co/works/pull/1017)
("Agents / Skills / Tasks"). Each Agent carries an identity (`SOUL.md`),
a role (`AGENTS.md`), a heartbeat directive (`HEARTBEAT.md`), tools
(`TOOLS.md`), an agent.yml manifest, plus runtime settings (provider

- model, permissions, heartbeat cadence, budgets).

All routes are `@CurrentUser()`-scoped. Cross-user reads return 404
(no existence leak via 403 — `security-agents-skills-tasks.md §9`).
Two reads also return other people's Agents that the caller may see in
the active Organization: `GET /api/agents/:id`, and `GET /api/agents`
with `view=shared` or `view=organization`.

## CRUD

| Method | Path                     | Description                                                                                   |
| ------ | ------------------------ | --------------------------------------------------------------------------------------------- |
| GET    | `/api/agents`            | List my Agents (scope/status/target/search)                                                   |
| POST   | `/api/agents`            | Create a new Agent (30/min)                                                                   |
| GET    | `/api/agents/:id`        | Get one                                                                                       |
| PATCH  | `/api/agents/:id`        | Partial update (30/min)                                                                       |
| DELETE | `/api/agents/:id`        | Archive (soft); pass `?hard=true` to delete                                                   |
| POST   | `/api/agents/:id/pause`  | ACTIVE/RUNNING/ERROR → PAUSED (30/min)                                                        |
| POST   | `/api/agents/:id/resume` | PAUSED/ERROR → ACTIVE, or back to RUNNING while the run it was paused in still works (30/min) |

## Agent definition files

The 5 canonical files are stored inline on `agents.{soulMd, agentsMd,
heartbeatMd, toolsMd, agentYml}` for every scope (Phase 4 / ADR-008).
Mission/Work/Idea-scope Agents use the same columns: storing their files
in the scope repo at `.works/agents/<slug>/<file>` is not built yet, so
a read always answers `storage: "db"`.

| Method | Path                                                        | Description                                                                                                                                                                 |
| ------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/agents/:id/files/:name`                               | Read one file. Returns `{name, body, hash, storage}`.                                                                                                                       |
| PUT    | `/api/agents/:id/files/:name`                               | Replace one file body. Body: `{body, expectedHash?, keepReplaced?}`. `keepReplaced`: the replaced text stays a version of its own. 64 KB cap + secret-scan + ETag (60/min). |
| GET    | `/api/agents/:id/files/:name/revisions?limit=&offset=`      | The versions of one file, newest first: `{data: [{id, savedAt, characters, authorKind, byYou, current}], meta: {total, limit, offset}}`. `limit` 1-50, default 20.          |
| GET    | `/api/agents/:id/files/:name/revisions/:revisionId`         | The text of one version: `{id, savedAt, body}`.                                                                                                                             |
| POST   | `/api/agents/:id/files/:name/revisions`                     | Keep a text among the versions and leave the file as it is. Body: `{body}`. Same cap and secret-scan (60/min).                                                              |
| POST   | `/api/agents/:id/files/:name/revisions/:revisionId/restore` | Make a version the text of the file again. Returns `{newHash, replacedHash, body}`; the replaced text stays a version (60/min).                                             |
| GET    | `/api/agents/:id/context-load`                              | How much of each section the Agent reads in a scheduled run, measured from the saved texts. Starts no run.                                                                  |

`context-load` answers `{total, sections, files, skills}`. `total` and each of
`sections` hold `usedTokens`, `budgetTokens` (`null` without a limit of its
own), `skippedTokens` and `state` (`under` 90 % of the limit, `near`, `over`).
Each of `files` holds `skippedCharacters`: a text that is too long loses its
beginning, so that many characters at the start of the file are not read.
`skills` names the skills left out because they do not fit.

Every save writes a version: the text, its time and who wrote it (a person,
the Agent, or `system` for a text from before versions were kept or from an
import). Quick saves of one person within ten minutes become one version,
unless a save takes a large part of the text away. The newest 20 versions of
a file stay, and every version younger than 30 days.

The hash in `expectedHash` covers all five files. When a save answers with a
conflict, read the file again: if its own text did not change, another file
did, and the save can be repeated with the new hash.

## Export / import

Per-Agent JSON envelope round-trip (Phase 6a, N5 override).

| Method | Path                                                               | Description                                                                                                                                                      |
| ------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/agents/:id/export`                                           | Returns `AgentExportEnvelope` (identity / model / runtime / avatar / files / bindings / budget). `?portable=true` leaves out every id of the workspace. (30/min) |
| POST   | `/api/agents/import?onConflict=&scope=&missionId=&ideaId=&workId=` | Import an envelope. Conflict modes: `skip` / `overwrite` / `rename` (default rename). (30/min)                                                                   |

The import answers `201` with `{ created, conflictResolution, originalSlug, finalSlug, warnings }`.
`warnings` holds one sentence for each part left out of the Agent. Today that is
a schedule with no upcoming time, or one longer than 64 characters: a new Agent
is created without a schedule, and an overwritten Agent keeps the one it had.

## Preview the prompt

| Method | Path                      | Description                                                                                |
| ------ | ------------------------- | ------------------------------------------------------------------------------------------ |
| POST   | `/api/agents/:id/dry-run` | What `run-now` would send. No body. Calls no model, stores no run, uses no budget (30/min) |

The answer holds `systemMessage` and `userMessage` with secrets taken out, the size of each of the `parts`, the `skills` with those left out, the names of the `tools`, `provider` and `modelId`. `inputCostUsd` is the estimated input cost of the first call, or `null` when no price is known. See [Preview prompt](../features/agents.md#preview-prompt).

## Notes

- Status transitions are guarded by the state-machine in
  `AgentsService.transition()`. Disallowed moves return 400, and a
  status that changes during the request returns 409. Pausing an Agent
  that is already paused changes nothing and answers 200 with
  `alreadyPaused: true`; the reason and note of the first pause stay. An
  Agent resumed while the run it was paused in still works answers
  `running`, not `active`: that run releases it when it ends.
- Activity-log rows, for the person who acted: `AGENT_CREATED`,
  `AGENT_PAUSED`, `AGENT_RESUMED`, `AGENT_ARCHIVED`, `AGENT_UNARCHIVED`,
  `AGENT_DELETED`, `AGENT_FILE_EDITED`, `AGENT_FILE_REVERTED`,
  `AGENT_BUDGET_EXCEEDED`, `AGENT_EXPORTED`, `AGENT_IMPORTED`,
  `AGENT_HEARTBEAT_COMPLETED`, `AGENT_HEARTBEAT_FAILED`,
  `AGENT_RUN_TRIGGERED`, `AGENT_RUN_STARTED`, `AGENT_RUN_COMPLETED`,
  `AGENT_RUN_FAILED`, `AGENT_RUN_CANCELLED`,
  `AGENT_TASK_ASSIGNED`, `AGENT_RUN_HELD` (an assignment queued behind a
  pause), `AGENT_RUNS_RELEASED`, `AGENT_COLLABORATOR_ENABLED`,
  `AGENT_COLLABORATOR_DISABLED`, `AGENT_COLLABORATOR_REMOVED` and
  `AGENT_COMPUTER_CONTROLLED`. `AGENT_FILE_REVERTED` is a save refused
  because the file changed elsewhere (status `failed`).
- `PATCH /api/agents/:id` writes one activity row, `AGENT_UPDATED`, when it
  changes `maxRunDurationSeconds`: its `details` carry `changedFields`,
  `from` and `to`. No other field writes one. File edits are
  `AGENT_FILE_EDITED`.
- `maxRunDurationSeconds` on `PATCH /api/agents/:id` is how long a
  heartbeat or a Task run of this Agent may take: 60 to 14400 seconds,
  `null` for the deployment's limit. It applies to runs that start
  afterwards. Every Agent answers it with `runTimeLimitDefaults`
  (`scheduledSeconds` from `AGENT_MAX_RUN_DURATION_SECONDS`, `taskSeconds`
  3600). A run on one of your own computers keeps the limit of that
  computer.
- `GET /api/runs/:runId/receipt` of a failed run carries `failure`: a
  `code` (`timeout`, `provider-error`, `tool-error`, `budget-stop`,
  `credits-exhausted`, `guardrail-refusal`, `swept-stale` or `unknown`), the
  time limit the run had and whether it was the Agent's own. A run that
  failed before this was recorded has none.
  `GET /api/runs?failureCode=timeout` lists only the runs that failed for
  that reason; repeat the parameter for several.
- `AGENT_HEARTBEAT_STARTED` and `AGENT_FILE_EDIT_FAILED` are defined but
  not written. Every heartbeat run already writes one row when it ends
  (`AGENT_HEARTBEAT_COMPLETED` or `AGENT_HEARTBEAT_FAILED`), and a cadence can fire
  every minute. Agent files are stored in the database, and an edit that
  is refused (name, size, a secret in the body) is answered to the caller
  instead of logged.
- Heartbeat dispatch lives in `agent-heartbeat-dispatcher.task.ts`
  (Trigger.dev cron). Per-Agent runs land in `agent-heartbeat.task.ts`
  with a CAS-claim on `agents.nextHeartbeatAt`.
