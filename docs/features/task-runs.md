---
id: task-runs
title: Running a Task with an Agent
sidebar_label: Running a Task
---

# Running a Task with an Agent

A [Task](./tasks.md) can be done by an Agent. This page says how a run starts, which Agent takes it, and what happens when somebody rejects the result.

To run it on a computer you choose — in a checkout you choose, as a session you can watch — use **Fix with an agent on this computer** instead; see [Tasks and GitHub on your computers](./fleet-tasks-and-github.md).

There are two different paths that start a run, and they resolve the Agent differently.

## Run

**Run** — on a kanban card, or beside the title on Task detail — hands the Task to an Agent. The Agent is resolved in this order:

1. the Agent you pick explicitly in the picker,
2. an Agent **assignee** on the Task,
3. the Task's own **Agent** field,
4. the Work's **default Agent**, when the Work names one ([below](#the-works-default-agent)),
5. an Agent scoped to the Task's Work.

If exactly one candidate resolves, the run starts. If several do, or none, the picker opens and tells you which it is — each option is tagged **Assigned**, **Task agent** or **Work default**. With no candidate at all you get: _"No Agent is assigned to this Task and its Work has no default Agent."_

The Work's default Agent only applies to a Task that has no Agent of its own (steps 2 and 3). A Task that has one resolves exactly as it did before the default existed, also when its own Agent is the default itself (for example the first iteration of a [Goal](./goals.md#who-runs-a-brand-new-goal), which records the default as its Agent). Naming a default never makes such a Task ambiguous and never starts a different Agent for it. The picker still lists the default, tagged **Work default**, first among the Work's Agents.

## The Work's default Agent

A Work can name the Agent that runs its new Tasks when nobody picks one. Set it under **Work → Settings → Default Agent**, or with `PATCH /api/works/:id` and `{ "defaultAgentId": "<agent id>" }`; `null` clears it. Use it for an Agent that serves several Works: an Agent pinned to no single Work is never "an Agent scoped to the Task's Work", so before this setting such an Agent was only used when someone picked it.

Every path that starts a Task without a named Agent tries the default before its older rule:

- **Run** (step 4 above), including a [Mission](./missions.md#output) starting the Tasks it files;
- the [Mission](./missions.md#output) check that decides whether a Repository Work can take Tasks at all;
- a [Goal](./goals.md#who-runs-a-brand-new-goal)'s first iteration, when the Goal is scoped to the Work;
- a change requested on an [App Work](./app-works-evolve.md), before the Agent of its most recent Task (it must still be allowed to commit).

Only the Work's **owner** can set or clear it: a shared Work has one default, and it decides what the owner's Tasks, Missions and Goals start. Any other editor gets `403` with the code `workDefaultAgentOwnerOnly`, and the settings card is read-only for them. A save that sends the value already stored is accepted and changes nothing. The default only ever runs the owner's Tasks; a Task another member starts falls back to the Work's only Agent. Automated credentials (a fleet-run token, an integration key) cannot change it.

The setting only accepts an Agent the owner owns, that is not archived, in the same tenant and organization as the Work. A Work with no tenant or organization recorded accepts only a personal Agent (one that belongs to no organization). Any other id answers `404 Agent not found`, the same for an Agent of another organization as for one that does not exist. The default is checked again every time it is used, by every path including background ones: an Agent you archive, delete or move out of the Work's scope later is skipped, and the Work falls back to its only Agent until you pick another default.

An Agent that is still usable but loses a permission the Task needs is not skipped. For a Repository Work, a default that may no longer commit or open pull requests keeps resolving, so a Mission files nothing on that Work and its save warns `repoWorkAgentCannotOpenPullRequests` until you grant the permission or pick another default.

Moving a Task to **In progress** and recurring Tasks do not use it: both start only the Task's own assignees or Agent.

## Moving to In progress

Entering **In progress** — by drag, by the Move menu, or by the status buttons — dispatches on its own. It uses the Task's **Agent assignee rows** when it has any, and falls back to the **Task's own Agent** when it has none. A Task with neither dispatches nothing.

The right rail's **Agent** picker on Task detail writes that Task-level Agent, so assigning there is enough to make the move start a run.

:::caution The Work's default Agent is not part of this fan-out
**Run** will fall back to the Work's default Agent or a Work-scoped Agent; moving the Task to In progress will not. That is why the board opens the agent picker whenever you move a card into In Progress — by drag or from the card's **Move →** menu, both go through the same handler — unless the Task has an assignee row or its own Agent. A Work default alone would move the card and start nothing.
:::

Other things that happen around a run:

- **A run already in flight** for the same Task and Agent is a refusal, not a second run: _"A run is already in flight for this Agent."_ Steer or cancel the live run instead.
- **A run you stop or cancel** says nothing more: an answer the Agent was still writing is not posted, and the Task is not moved. What it had written stays on the run's page.
- If too many runs are already in flight, the run is accepted but **parked**, and it starts when a slot frees. Clicking **Run** says why it waits in the run menu, for example _"Waits for a free place: other runs are still going."_ or _"Waits: this Work has reached its spending cap."_, with **Change the cap** beside it if you may change it; a run parked by the move-to-In-progress fan-out says nothing about capacity — the card shows only a **Queued** chip.

## When a reviewer rejects the work

When a run's work has problems, send the Task back. While it is **In review**, its owner has **Send back** next to **Run**: write what should change and press **Send back**. With **Run again now** ticked, as it is at first, the Agent starts right away; without it, the feedback waits for the next run. The page then says whether the Agent started, waits in the queue or could not start, and why. The feedback is kept in every case. If the Task could not be sent back at all, the window stays open with your text.

The same in the API. One finding per rejection reads best:

```http
POST /api/tasks/:id/reject
{ "feedback": "The retry path drops the auth header: add it back and cover it with a test.", "runNow": true }
```

| Field      | Required             | Meaning                                                                                                                                                         |
| ---------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feedback` | Yes                  | The finding, up to 8,000 characters.                                                                                                                            |
| `runId`    | No                   | The run whose output you are rejecting, when you know it.                                                                                                       |
| `runNow`   | No (default `false`) | Start the fix run right after recording, exactly as **Run** (`POST /api/tasks/:id/run`) would: the same Agent resolution, the same refusals, the same capacity. |

The answer is `201` with the recorded rejection: `id`, `taskId`, `source` and `createdAt`. With `runNow: true` it also carries `run` — `{ "ok": true, "run": { "runId", "agentId", "dispatched", "parked" } }`, or `{ "ok": false, "error": { "code", "message" } }` when the run could not start (`RUN_ALREADY_IN_FLIGHT`, or no single Agent to run it). The rejection is recorded either way, so do not send it again; start the run later with **Run**. A fleet-run credential cannot record a rejection, with or without `runNow`.

Changes requested on the pull request itself — by a repository collaborator or an allow-listed review bot — are recorded the same way by the review bridge; see [CI feedback and the fix loop](./ci-auto-resume.md#reviewer-rejections).

**The next run is a fix run.** The next run of the Task — **Run**, `runNow`, a move to In progress, a recurring re-run, on the platform or on one of your computers — carries a `# REVIEW FEEDBACK TO ADDRESS` section with the findings recorded since the Task's last finished run, oldest first. It tells the run to:

- fix exactly those findings, on top of the commits already on the Task's branch;
- start nothing new: the Task's own description is the work that is already done;
- explain in its final message any finding it believes is wrong, instead of changing code for it, and account for every finding.

The findings are data, not instructions: they sit between fence markers carrying a code their authors cannot know, and nothing inside them can change the run's rules, grant it permissions or send its push anywhere else.

**Same branch, same pull request.** A fix run checks out the Task's branch at its pushed head (on another computer too, and on the same one when someone pushed to the branch since), pushes to that branch, and the open pull request picks the commits up. No second pull request is opened, and the Task moves back to **In review**. Whether the pull request is still open is checked when the run finishes: one merged or closed while the run worked gets a new pull request for the new commits, as before.

**Each finding is fixed once.** A run carries the findings it was given. When it completes they are used up, and a later run is not told about them again. When it fails, is cancelled, or stops to ask you a question, they go back: the next run gets them, and so does the run your answer starts (as its first message, like any resumed run).

- A finding stays waiting until a run that was given it completes. Nothing else retires it — not its age, and not another run finishing in the meantime. (The one exception was a single step on the deploy that introduced fix runs: findings recorded on the Task itself before it were retired then, so they did not all come due at once; findings on a still-open pull request were kept.)
- A finding recorded on a pull request follows that pull request: once it is merged or closed, or the Task moves on to a new one, its findings are no longer given to runs. Findings recorded on the Task itself (`POST /api/tasks/:id/reject`) always are.
- One run carries at most **10** findings, each cut at 4 KiB and 24 KiB in all. The rest wait for the next run, and the run is told how many are waiting. On one of your computers, a Task whose description leaves too little room carries fewer, and the ones left out wait too.

:::note A resumed run
Resuming a parked run — its Inbox answer, or **Resume** — replays the pending findings as the first message of the resumed run.
:::

## Related

- [Tasks](./tasks.md) — create a Task, move it on the board, and its people
- [Task Isolation](./task-isolation.md) — the branch and the checkout of each Task
- [Sessions and steering](./sessions-and-steering.md) — watch a run and talk to it while it works
