---
id: tasks
title: Tasks API
sidebar_label: Tasks
sidebar_position: 42
---

# Tasks API

Trackable work items assigned to users or Agents. Shipped as a
plugin capability per ADR-013; the first-party **Ever Works Task
Tracker** plugin is a thin shim over the platform's own DB-backed
implementation. Community plugins (Linear / Jira / GitHub Issues)
drop in by implementing the same `ITaskTrackerPlugin` contract.

All routes are `@CurrentUser()`-scoped. Cross-user reads return 404.
Two reads also return other people's Tasks that the caller may see in
the active Organization: `GET /api/tasks/:id`, and `GET /api/tasks` with
`view=shared` or `view=organization`.

## CRUD

| Method | Path             | Description                                                            |
| ------ | ---------------- | ---------------------------------------------------------------------- |
| GET    | `/api/tasks`     | List with filters (status, priority, scope, label, search). Paginated. |
| POST   | `/api/tasks`     | Create a Task. (60/min)                                                |
| GET    | `/api/tasks/:id` | Get one.                                                               |
| PATCH  | `/api/tasks/:id` | Update fields. (60/min)                                                |
| DELETE | `/api/tasks/:id` | Delete (cascades to side rows). (30/min)                               |

`GET /api/tasks?involvedAgentId=<agent id>` lists only the Tasks that Agent takes part in: as
assignee, reviewer, approver or as the Task's own Agent.

## Transitions

State machine — see `TaskTransitionService`:

```
backlog   → todo / cancelled
todo      → in_progress / blocked / cancelled
in_progress → in_review / blocked / done / cancelled
in_review → in_progress / blocked / done / cancelled
blocked   → todo / in_progress / cancelled
done      → in_progress  (reopen)
cancelled → backlog / todo  (reopen)
```

`→ in_progress` requires that no blocker is open. `force=true` does not override it.

`→ done` requires:

1. No open blockers (integrity — `force=true` does NOT override).
2. When `requireAllApprovers=true`, all approvers must be approved
   (policy — `force=true` DOES override).

| Method | Path                        | Description                    |
| ------ | --------------------------- | ------------------------------ |
| POST   | `/api/tasks/:id/transition` | Body: `{to, force?}`. (60/min) |

### Refusal codes

A refused move or edit carries a `code` next to `statusCode`, `error` and
`message`:

| `code`                      | Status | When                                                                                                                |
| --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| `TASK_MOVE_NOT_ALLOWED`     | 400    | No move leads from the Task's status to the one asked for, or somebody else moved the Task first: load it again.    |
| `TASK_NOT_PERMITTED`        | 403    | Moves only. The caller sees the Task but is not its owner, an assignee, an approver or a reviewer.                  |
| `TASK_BLOCKERS_OPEN`        | 409    | The move to `in_progress` or `done` waits for open blockers.                                                        |
| `TASK_APPROVAL_NOT_ASKED`   | 403    | Approvals only. Nobody asked the caller to approve the Task.                                                        |
| `TASK_NOT_IN_REVIEW`        | 409    | Approvals only. The Task is not `in_review`.                                                                        |
| `TASK_REVIEW_LIMIT_REACHED` | 409    | An Agent is asked to review again, and the Task has used all its automatic reviews.                                 |
| `TASK_REVIEW_NOT_POSSIBLE`  | 409    | An Agent is asked to review again what no Agent can review: a merged pull request, or a change too large to read.   |
| `TASK_REVIEW_TRY_LATER`     | 409    | An Agent is asked to review again, and the pull request could not be read right now.                                |
| `TASK_BLOCK_CYCLE`          | 409    | The blocking Task asked for in `POST /api/tasks/:id/blocks` already waits for this one, directly or through others. |
| `TASK_PARENT_CYCLE`         | 409    | The parent asked for in `PATCH /api/tasks/:id` is the Task itself or one of its sub-tasks.                          |
| `TASK_PART_NEEDS_WORK`      | 403    | Reads only. The caller reads the Task but is neither its owner nor in the Work that this part of it shows.          |
| `TASK_REPOSITORY_CLOSED`    | 403    | `GET /api/tasks/:id/diff` only. The caller has no account at the git provider that opens the Task's repository.     |

Other refusals have no `code`: a missing approval, for example, or the `404` that `PATCH /api/tasks/:id`
answers to everybody but the owner.

## Reading the parts of a Task

Everyone who may read a Task (`GET /api/tasks/:id`) may read its parts, and anybody else gets the same `404`. Four
parts show the Task's Work, so they answer the Task's owner and the members of that Work, and `403` with
`TASK_PART_NEEDS_WORK` for any other reader.

| Method | Path                                | For whom          | Description                                                                                                                 |
| ------ | ----------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/tasks/:id/subtasks`           | Readers           | The sub-tasks the caller may read, with their Agents and approvals. The other ones are left out, also of `meta.total`.      |
| GET    | `/api/tasks/:id/attachments`        | Readers           | The files by name. For a caller who does not own the Task, `canOpen` says whether the Work lets them open the file.         |
| GET    | `/api/tasks/:id/decision-conflicts` | Readers           | Settled decisions this Task may re-open, from the documents the caller may read.                                            |
| GET    | `/api/tasks/:id/pr-status`          | Readers           | The pull request and its checks. Only a read by the owner can refresh them from the git provider.                           |
| GET    | `/api/tasks/:id/diff`               | Members of a Work | The code changes, read with the caller's own connection to the git provider.                                                |
| GET    | `/api/tasks/:id/delivery`           | Members of a Work | Where a merged change stands. Follow-up Tasks the caller may not read are left out.                                         |
| GET    | `/api/tasks/:id/cost`               | Members of a Work | What the Task cost, run by run. `containment` and `containmentHolds` name computers of the owner and are sent to them only. |
| GET    | `/api/tasks/:id/spend`              | Members of a Work | See [Spend](#spend).                                                                                                        |

## Members

| Method | Path                                           | Description                                                                                      |
| ------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| POST   | `/api/tasks/:id/assignees`                     | Add `{assigneeType, assigneeId}`. (60/min)                                                       |
| DELETE | `/api/tasks/:id/assignees/:assigneeId`         | Remove one.                                                                                      |
| POST   | `/api/tasks/:id/reviewers`                     | Add a reviewer.                                                                                  |
| DELETE | `/api/tasks/:id/reviewers/:reviewerId`         | Remove one, by the `id` of its entry.                                                            |
| POST   | `/api/tasks/:id/approvers`                     | Add an approver.                                                                                 |
| DELETE | `/api/tasks/:id/approvers/:approverId`         | Remove one, by the `id` of its entry. The Task no longer waits for their approval.               |
| POST   | `/api/tasks/:id/approval`                      | Body: `{decision}`, `approved` or `rejected`: the caller's own answer. (60/min)                  |
| POST   | `/api/tasks/:id/review`                        | Body: `{state, feedback?}`, `approved` or `requested-changes`: the caller's own review. (60/min) |
| POST   | `/api/tasks/:id/agent-reviews/:reviewId/retry` | The owner asks an Agent once more for a review that gave no answer. (10/min)                     |
| GET    | `/api/tasks/:id/people`                        | Assignees, reviewers and approvers with their names and what each reviewer and approver decided. |
| POST   | `/api/tasks/:id/blocks`                        | Add `{blockedByTaskId}`.                                                                         |
| DELETE | `/api/tasks/:id/blocks/:blockId`               | Remove a blocker.                                                                                |
| POST   | `/api/tasks/:id/relations`                     | Add `{relatedTaskId, kind}` — `related` / `duplicates` / `follow-up`.                            |
| DELETE | `/api/tasks/:id/relations/:relationId`         | Remove a relation.                                                                               |
| GET    | `/api/tasks/:id/links`                         | Blockers and relations in both directions, for everyone who may read the Task.                   |

An approval belongs to the person who was asked: `POST /api/tasks/:id/approval` answers the entry of the
signed-in person and nobody else's, also not for the Task's owner. It needs the person's own session, so an API
key, an integration, a fleet run or an assistant is refused. The answer can be changed while the Task is
`in_review`. A Task that enters `in_review` sends each person who has not approved it a notification.

A review works the same way with `POST /api/tasks/:id/review`, and holds no gate. `requested-changes` needs
`feedback`, which the next run of the Task is given; `GET /api/tasks/:id/people` answers it with the reviewer's
entry. The answers of people go back to `pending` when the Task enters `in_review` again.

`GET /api/tasks/:id/people` answers everyone who may read the Task. `name` is `null` for a deleted account.

An approver that is an Agent has a `lastReview` there, `{id, status, reason, at, askAgain}`, or `null` before its
first review. `status` is `running`, `answered` or `not-run`, and `reason` says why it did not run: `agent-gone`,
`own-work`, `no-runtime`, `own-computer`, `not-started`, `run-failed`, `stopped`, `no-answer` or `new-commit`.
While the Task is `in_review` it also says why no review of the present commit is started: `too-large`,
`unreadable-file`, `no-changes`, `no-pull-request`, `pull-request-closed`, `reviews-used-up`, `switched-off` or
`not-readable`. `at` is `null` then.
With `askAgain: 'yes'` the owner can send its `id` to `POST /api/tasks/:id/agent-reviews/:reviewId/retry`. That
starts one review of the newest commit, which counts among the automatic reviews of the Task, and answers with the
approver. A second request while that review runs starts nothing. Like an approval, it needs a person's session.

`GET /api/tasks/:id/links` answers `{links, hiddenBlockers, canAdd}`. A link is `{id, kind, heldByTaskId, task, canRemove}`:
`kind` is `blocked-by`, `blocks`, `related`, `duplicates`, `duplicated-by`, `follow-up-of` or `followed-up-by`, seen from
the Task asked for, and `heldByTaskId` is the Task whose `DELETE` route removes it. A linked Task the caller may not open
is left out; `hiddenBlockers` counts the unfinished ones this Task waits for.

## Watching

For anyone who may read the Task, always about the caller. Each answers `{watching, count, unwatchEndsAccess}`;
`unwatchEndsAccess` is `true` when the caller can read the Task only because somebody added them as a watcher.

| Method | Path                      | Description                                                            |
| ------ | ------------------------- | ---------------------------------------------------------------------- |
| GET    | `/api/tasks/:id/watchers` | Whether you watch the Task, and how many people do.                    |
| POST   | `/api/tasks/:id/watch`    | Start watching: you get its notifications. Twice is the same. (60/min) |
| DELETE | `/api/tasks/:id/watch`    | Stop watching. (60/min)                                                |

## Chat

| Method | Path                                   | Description                                                                                                                                                                                                                                               |
| ------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/tasks/:id/chat?limit=&offset=`   | Paginated chat thread (newest last). Each entry of `attachments` has `uploadId` and, when it can be opened, `filename`, `mimeType`, `sizeBytes`, `url`.                                                                                                   |
| POST   | `/api/tasks/:id/chat`                  | Post a message. Body secret-scanned, 16 KB cap. Mention parser strips unknown @ tokens server-side (T6 mitigation). `attachments: [{ uploadId, filename? }]` takes uploads of the Task's Work, 400 for any other; with one, `body` may be empty. (60/min) |
| PATCH  | `/api/task-chat-messages/:id`          | Edit within 5 min of `createdAt`. Past the window returns 403. (60/min)                                                                                                                                                                                   |
| GET    | `/api/tasks/:id/mention-candidates?q=` | Up to eight people and Agents to mention: `{candidates: [{type, id, slug, name, status}]}`. `q` is a part of a name, 80 characters at most.                                                                                                               |

A message mentions somebody by their short name: `@<slug>`. An Agent's short name wins over a person's. A person can
be mentioned when they may already read the Task; they get one notification per message, and an edit only notifies
the people it adds. Any other name stays plain text, without an error. Messages of an integration or of a fleet run
mention no people. Only the Task's owner is offered Agents, since only their message starts one.

## Recurring tasks (Phase 17)

| Method | Path                               | Description                                                                                                                                                                                                                                                                                 |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/tasks/:id/recurring`         | Body: `{recurrenceRule \| recurrenceCron, recurrenceTimezone?, recurrenceEndsAt?, recurrenceMaxOccurrences?, recurrenceMaxOpenInstances?}`. RRULE per RFC 5545. `recurrenceMaxOpenInstances`: 1–100, `null` = no limit, omitted = keep; a body of it alone updates only the limit. (30/min) |
| POST   | `/api/tasks/:id/recurring/run-now` | Fire the template now. Body (optional): `{force?: boolean}` runs it even at its open-instance limit; any other field is ignored. 409 `SCHEDULE_ALREADY_RUNNING` / `SCHEDULE_NO_AGENT` / `SCHEDULE_OWNER_ARCHIVED` / `SCHEDULE_TOO_MANY_OPEN`. (10/min)                                      |
| DELETE | `/api/tasks/:id/recurring`         | Stop recurrence on a template. Existing spawned instances are kept.                                                                                                                                                                                                                         |

The `task-recurrence-dispatcher` Trigger.dev cron walks templates
where `nextOccurrenceAt <= now`, CAS-claims each one, clones a
fresh instance via `cloneRecurringTaskAsInstance`, and advances
`nextOccurrenceAt` to the next computed slot. The instance (from a
scheduled fire and from run-now alike) carries the template's run
settings as deep copies: `extraRepos` (with each entry's `writable`
flag, so a read-only mount stays read-only), `isolationMode`,
`acceptanceChecks` and `maxGateAttempts`.

A template with `recurrenceMaxOpenInstances` set is counted first
(`TaskRepository.countOpenRecurrenceInstances`, under the
per-template claim run-now also holds). At the limit the slot is
SKIPPED: `nextOccurrenceAt` advances, `recurrenceOccurredCount`
does not, `recurrenceSkippedAt` is stamped and a `schedule_skipped`
activity row names the open instances. The rule is
`recurrenceOpenInstancesWhere` in
`packages/agent/src/tasks-domain/recurrence-overlap.ts`; see
[Recurring Tasks](../features/recurring-tasks.md#at-most-n-open-at-a-time).

## Spend

| Method | Path                                           | Description                     |
| ------ | ---------------------------------------------- | ------------------------------- |
| GET    | `/api/tasks/:id/spend?since=&until=&currency=` | Per-Task spend rollup in cents. |

Backed by `PluginUsageRepository.getTotalSpendCentsForTask()` over
the `plugin_usage_events.taskId` column (Phase 11.4 migration adds
the column + index).

## Notes

- Slugs are generated atomically per-user (`UserTaskCounter`) as
  `T-<n>`.
- Activity-log rows: `TASK_CREATED / UPDATED / DELETED /
TRANSITIONED / ASSIGNEE_ADDED / ASSIGNEE_REMOVED / BLOCKER_ADDED /
BLOCKER_REMOVED / COMMENTED / MERGED / MERGE_REFUSED /
RECURRENCE_FIRED`.
- Assigning someone writes `ASSIGNEE_ADDED`. A person or an agent moving
  a Task to `done` writes `TRANSITIONED` with `details.to = 'done'`.
  `TASK_ASSIGNED` and `TASK_COMPLETED` are defined but not written, so
  one action never shows twice.
- `RECURRENCE_FIRED` is written on the template for each scheduled fire
  of a recurring Task, with the new instance in `details`. Run now writes
  `SCHEDULE_EXECUTED` instead.
- `→ in_progress` with any Agent assignee fan-outs to the
  `agent-task-execute` Trigger.dev runs (Phase 15.3). `@<agent-slug>`
  mentions in chat fan-out to `agent-chat-reply` (Phase 15.4). Both
  dispatch hooks are failure-tolerant — the platform write succeeds
  even if the Trigger.dev runtime is unavailable.
