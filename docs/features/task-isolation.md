---
id: task-isolation
title: Task Isolation (worktree per Task)
sidebar_label: Task Isolation
---

# Task Isolation

When an Agent works on a [Task](../api/tasks.md), it changes files in your Work's repository. **Task isolation** gives every Task its own branch and its own checkout, so two Agents working at the same time never overwrite each other, and nothing lands on your main branch until you say so.

Turn it on and each agent-executed Task gets:

- a dedicated **branch** (`task/<slug>-<id>`: the Task's slug, then its full id) cut from a base branch you choose,
- a **private working copy** of the repository — the Agent's edits are invisible to every other Task until the branch is pushed,
- a **pull request** when the Task finishes, instead of a direct commit,
- an explicit **conflict** state when the branch can no longer merge cleanly.

## Turning it on

Isolation is a Work setting under **Work → Settings → Task isolation**.

| Setting                   | Values                                          | What it does                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `taskIsolation`           | `off` (default) · `worktree`                    | Whether agent-executed Tasks under this Work get their own branch + checkout.                                                                                                     |
| `taskIsolationBaseBranch` | branch name                                     | What each Task branch is cut from. Defaults to the repository's default branch.                                                                                                   |
| `taskIsolationTargetRepo` | `work-output` · `data` · `provider` · `website` | Recorded on the Work. The Work's kind decides where the branch is created: its **data** repository when it has one, otherwise its Work Repository (`website`), as on an App Work. |
| `taskBranchCleanup`       | `on-merge` (default) · `manual`                 | Whether the nightly sweep deletes branches with nothing left to merge ([Cleanup](#cleanup)), or you delete them.                                                                  |

The same fields are writable over the API with `PATCH /api/works/:id`.

A [Mission that files Tasks](./missions.md#output) relies on this setting for a Repository Work: it files Tasks on one only while `taskIsolation` is `worktree`, because only then does each Task become a branch and a pull request. It never turns the setting on by itself.

The Agent that runs those Tasks also has to be allowed to commit and to open pull requests. When the Work is served by an Agent shared with other Works, name it as the Work's [default Agent](./task-runs.md#the-works-default-agent) (`defaultAgentId`, same `PATCH /api/works/:id`) so Tasks nobody assigned, including a Mission's, run with it.

## Per-Task override

A single Task can opt in or out regardless of the Work setting, except on an App Work: every agent-executed Task there is isolated and cannot opt out. On the Task detail page, the **Branch** panel shows an isolation selector while the Task has no branch yet:

| Selection            | Stored `isolationMode` | Effect                                              |
| -------------------- | ---------------------- | --------------------------------------------------- |
| Inherit from Work    | `null`                 | Follows the Work's `taskIsolation` setting.         |
| On — isolated branch | `on`                   | This Task always gets its own branch.               |
| Off — work directly  | `off`                  | This Task writes straight to the Work repositories. |

Over the API the same field is `isolationMode` on `POST /api/tasks` and `PATCH /api/tasks/:id`.

## The Branch panel

Once a Task has a branch, the panel replaces the selector with the branch cockpit:

- the **branch name** with a copy button, and the short **base SHA** it was cut from,
- a **state** pill — `created` → `pushed` → `pr-open` → `merged`, plus `conflict`, `discarded` and `cleaned`,
- a link to the **pull request** when one is open,
- **Discard branch**, which deletes the remote branch and resets the Task's workspace identity so the next run starts clean. On a Task that spans several repositories it discards the branch in _every_ repository the Task pushed, not only the primary, and clears the linked pull requests with it. A repository whose branch could not be deleted — a refused token, a protected branch, or a plain `git` remote, which has no delete-branch API — keeps its entry, marked `failed`, so the branch and the pull request it left open are still on the record. This is irreversible and asks for confirmation.

The same branch state appears as a chip on the Task's card on the [board](../api/tasks.md).

## When a run is finished

A run is _Running_ until its checks are done and its pull request is open, not only while the Agent works. Its second line says which step it is at. When the pull request cannot be opened, for example because the access to the repository has run out, the run is _Failed_ and names the reason.

While the checks run and the pull request is opened, the Agent itself is done. It reads what you write to it by then, or your answer to its question, when it tries again after red checks. Otherwise its next run starts with it, as soon as this one is over.

## When a run does not end well

A cloud run can end before its work is done: the acceptance checks stay red, somebody stops or cancels it, an AI call fails, or it reaches its [time limit](./agents.md#budgets--guardrails) or its [cap for one run](./budgets-and-usage.md#the-cap-for-one-run). What it had changed is then saved on the Task's branch, and the Task's thread names the branch. No pull request is opened and the Task does not move to _In review_. The next run of the Task goes on from there; **Discard branch** throws the work away.

- A run that changed nothing saves nothing and says nothing. One that reached its time limit says so all the same, with the limit it had.
- A branch you discard while the run is still ending stays discarded. The last changes of that run are not saved.
- The saved work passes the same checks as finished work, such as the one for GitHub workflow files. Work that is refused, or that cannot be pushed within five minutes, is not saved, and the thread says so.
- A Task whose pull request is already open gets the work added to it, except where the merge policy lets agents merge it.
- A cancelled run has about half a minute to save its work. A very large change can take longer: the branch then shows it, without a word in the thread.
- A machine that is lost in the middle of a run takes its unsaved changes with it.

## When a branch conflicts

If the base branch moves on and the Task branch can no longer merge, the branch state becomes `conflict` and the panel shows a banner listing the exact conflicting paths.

**Resolve conflicts** re-runs the Task's Agent against the conflicted branch — the Agent sees the named paths and resolves them, and the Task moves back to _In progress_. If you would rather start over, **Discard branch** throws the branch away and the next run cuts a fresh one.

| Action            | API                                     | Result                                                                                         |
| ----------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Resolve conflicts | `POST /api/tasks/:id/resolve-conflicts` | 200 — branch back to `pushed`, Task back to `in_progress`. 409 if the Task is not in conflict. |
| Discard branch    | `POST /api/tasks/:id/discard-branch`    | 200 — branch deleted in every repository the Task spans, workspace identity reset. Idempotent. |

## Cleanup

With `taskBranchCleanup: on-merge`, a nightly sweep looks at the remote branches of Tasks that are done or cancelled, and of Tasks without a sign of life for 14 days (`TASK_BRANCH_GC_STALE_DAYS`: no change to the Task, no pull-request status read and no CI result for its head in that time, so a pull request still open for review keeps its branch; a Task whose pull request the provider answers "not found" for is left alone until it is done or cancelled). It deletes a branch only when nothing on it would be lost:

- every commit on it is already in the base branch, or
- its pull request was merged and nothing was pushed to the branch afterwards. A squash or rebase merge counts.

Any other branch stays, also when its Task is cancelled, so you can finish the work by hand. A branch stays too when the provider does not answer or refuses the delete. In a Task that spans several repositories each branch is judged on its own, and the Task becomes `cleaned` once all of them are gone.

The sweep looks at up to 200 Tasks a night, those it has not looked at for the longest time first. It comes back to a branch it kept after a week, or on the next night when the Task has changed or something went wrong. When an account has reached the request limit of its Git provider, the sweep leaves the other Tasks of that account for the next night and goes on with the Tasks of other accounts.

The sweep does not look at a Task whose branch state is already `merged`. To have those branches removed too, turn on the automatic deletion of merged branches in the repository's settings at your Git provider.

With `manual`, the sweep deletes nothing. Use **Discard branch**.

## Related

- [Quality Gates](./quality-gates.md) — the checks a Task branch must pass before it is accepted.
- [Merge Policy](./merge-policy.md) — whether an Agent may land its own pull request.
- [Git Operations](./git-operations.md) — how the platform talks to your Git provider.

Sessions on computers start in their own worktree too — see [Session git & actions](./fleet-session-git.md).
