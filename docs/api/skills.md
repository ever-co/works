---
id: skills
title: Skills API
sidebar_label: Skills
sidebar_position: 41
---

# Skills API

Reusable, versioned Markdown-with-frontmatter instructions Agents
pull in when relevant. Shipped as a plugin capability per ADR-012;
the first-party **Ever Works Skills** plugin sources the curated
catalog from the [`ever-works/skills`](https://github.com/ever-works/skills)
GitHub repo.

All routes are `@CurrentUser()`-scoped. Cross-user reads return 404.

## Catalog (read-only union across enabled `skills-provider` plugins)

| Method | Path                        | Description                                                                                |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/api/skills/catalog`       | Paginated catalog union. Query: `limit`, `offset`, `search`, `tags=a,b`. (global throttle) |
| GET    | `/api/skills/catalog/:slug` | One catalog entry by slug.                                                                 |

## Installed Skills (per-user)

| Method | Path                                  | Description                                                                                          |
| ------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| GET    | `/api/skills`                         | List my Skills (filter: ownerType / ownerId / search).                                               |
| GET    | `/api/skills/:id`                     | Get one.                                                                                             |
| POST   | `/api/skills`                         | Create a custom Skill. (30/min)                                                                      |
| PATCH  | `/api/skills/:id`                     | Update body / frontmatter. (60/min — autosave-friendly)                                              |
| DELETE | `/api/skills/:id`                     | Delete (cascades to bindings). (30/min)                                                              |
| POST   | `/api/skills/install`                 | Install a catalog skill at the requested scope. Body: `{slug, ownerType, ownerId}`. (60/min)         |
| POST   | `/api/skills/:id/update-from-catalog` | Replace an installed Skill by the newer version of its catalog. Body: `{seenContentHash?}`. (60/min) |

List rows and `GET /api/skills/:id` carry `updateAvailable` and
`latestCatalogVersion`: whether the catalog the Skill came from has a newer
version. When the catalog does not answer within 1.5 seconds, they say no
update, and the next read has the answer. The versions of a catalog are kept for
five minutes, so a new one can show that much later. One Skill also carries
`changedSinceInstall`: `true` when it was edited after it was installed, `null`
when that is not known.

`update-from-catalog` answers 409 with the code `skill_up_to_date` when there is
nothing newer, and with `skill_changed_meanwhile` when `seenContentHash` is not
the Skill's current `contentHash`. Bindings, files, the command and the switch
stay as they are.

## A Skill from a finished run

| Method | Path                          | Description                                                                                                                       |
| ------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/skills/from-run`        | Draft a Skill from a run of yours that finished cleanly. Body: `{runId, ownerType?, ownerId?, title?, emphasis?}`. 202. (10/hour) |
| GET    | `/api/skills/from-run/:runId` | Where it stands: `{runId, state, skillId, title, lastOutcome}`.                                                                   |
| POST   | `/api/skills/:id/accept`      | Accept the draft. Until then no run reads it. (30/min)                                                                            |

`state` is `none`, `drafting`, `needs_review` or `accepted`. `lastOutcome` is
`drafted`, `nothing_usable`, `rejected`, `failed` or `null`. A second `POST`
for the same run answers with the same Skill. A draft is thrown away with
`DELETE /api/skills/:id`.

A refusal is a `422` with a `code`: `runNotCompleted` (the run is still open,
failed or was cancelled), `notProposed` (the Skill waits for no review) or
`stillDrafting` (its text is not there yet).

## Repairing a Skill

A Skill no run can use says why in `readiness`. One route repairs it:
`POST /api/skills/:id/repair`, 202. (10/min)

| `action`   | Body                   | What it does                                                                        |
| ---------- | ---------------------- | ----------------------------------------------------------------------------------- |
| `attach`   | `targetType, targetId` | Creates the binding. `targetType: "tenant"` needs no `targetId`.                    |
| `unmute`   |                        | Switches every binding on that is muted for the runs of Agents.                     |
| `enable`   |                        | Switches the Skill on.                                                              |
| `recheck`  |                        | Checks the Skill again.                                                             |
| `delegate` | `agentId`, `restart?`  | Opens one Task for that Agent, which lists everything that is missing, and runs it. |

The answer is `{action, bindingId?, unmutedCount?, taskId?, runId?, runState?, readiness}`.
`readiness` is the Skill after the repair, with `stale: true` when the check did
not finish in time. `runState` is `started`, `queued` (no free slot yet),
`starting` (the answer did not wait for it) or `failed`: the
Task is there, and it can be run from its own page.

A Skill has at most one unfinished repair Task. While there is one, the Skill
carries it as `openRepair: {taskId, taskSlug, agentId, agentName, openedAt, openedById}`
in the list, in `GET /api/skills/:id` and in its readiness. `restart: true` cancels
that Task and opens a new one. The Task is private to you, like the Skill.

A refusal has a `code`:

| Status | `code`             | Meaning                                                                             |
| ------ | ------------------ | ----------------------------------------------------------------------------------- |
| 409    | `bindingExists`    | It is attached there already. The body names `bindingId` and `isMuted`.             |
| 409    | `repairInProgress` | A repair is open. The body has the fields of `openRepair`.                          |
| 422    | `nothingToRepair`  | The Skill is ready, switched off or waits for a review. The body names `cardState`. |

## Bindings

Many-to-many between Skills and targets (Agent / Work / Mission /
Idea / Tenant). Resolution priority: lower number wins. Bindings
with `injectIntoAgent=false` are excluded from AI-run prompt
assembly; `injectIntoGenerator=true` surfaces them on Work
generator runs.

A Work generator run applies the `injectIntoGenerator=true` bindings
of the user it runs as (the one who started it, or the schedule's
owner): their bindings on that Work plus their tenant bindings. They
are kept in priority order within 4000 tokens (the default an Agent
run gets) and appended to each structured AI instruction of the step
pipeline (`standard-pipeline`, `gtm-pipeline`). Pipelines that run
themselves (`agent-pipeline`, `claude-code`, `claude-managed-agent`,
`codex`, `gemini`, `hermes-agent`, `opencode`) get them in their system
prompt; the workers of `agent-pipeline`, which write the texts, get them
too. The Work's prompt and stored request are not changed. Pipelines that
hand the run to an outside automation service (`activepieces`,
`composio`, `make`, `sim-ai`, `zapier`) do not receive them.

| Method | Path                       | Description                                                                                                   |
| ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/skills/:id/bindings` | List all bindings of one Skill.                                                                               |
| POST   | `/api/skills/:id/bindings` | Create a binding. Body: `{targetType, targetId, priority?, injectIntoAgent?, injectIntoGenerator?}`. (60/min) |
| GET    | `/api/skill-bindings`      | List your bindings on one target: `?targetType=work&targetId=…`. 404 when the target is not yours.            |
| PATCH  | `/api/skill-bindings/:id`  | Change one binding. Body: `{priority?, injectIntoAgent?, injectIntoGenerator?}`. (60/min)                     |
| DELETE | `/api/skill-bindings/:id`  | Remove one binding by id. (60/min)                                                                            |

Attaching a Skill to a target it is attached to already answers 409 with the
code `skill_already_attached`; change the existing binding instead.

The list of a target answers `{data, inherited}`: `data` holds the bindings
on the target itself, `inherited` your tenant bindings, which reach it too.
Each row carries a short view of its Skill
(`{id, slug, title, description, version, cardState}`), without the text.

## Notes

- `SkillBindingRepository.resolveActive()` is the single source
  of truth for "which skills apply to this AI run?". Used by
  `AgentRunService` (Phase 10), `SkillsService.resolveActiveForAgent()`,
  the agent's skill tools and, for Work generator runs,
  `GeneratorSkillsService`.
- Activity-log rows: `SKILL_INSTALLED`, `SKILL_ATTACHED_TO_AGENT`,
  `SKILL_INVOKED`, `SKILL_FILE_EDITED`.
- All body writes are secret-scanned (hard-reject) and capped at
  64 KB (mirrors Agent files).
