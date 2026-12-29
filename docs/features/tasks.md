---
id: tasks
title: Tasks
sidebar_label: Tasks
---

# Tasks

A **Task** is one trackable unit of work — a fix, a review, a chore — with a status, a priority, labels, and optionally an Agent that executes it. Where a Work is a finished website and a Mission is a standing goal that keeps proposing new ones, a Task is the small, concrete thing somebody (or some Agent) actually does next.

Reach for a Task when you know what needs doing and want it tracked to completion. Tasks live at `/tasks`.

The Tasks surface carries a two-tab strip — **Tasks | Triggers**. Everything below describes the Tasks tab; the [Triggers tab](#the-triggers-tab) holds the standing rules that create Tasks for you when something happens outside the platform.

## When to use a Task vs a Work, Mission or Idea

| You want to…                                                   | Use a…                           |
| -------------------------------------------------------------- | -------------------------------- |
| Track one concrete piece of work through to done               | **Task**                         |
| Hand a piece of work to an Agent and watch the run             | **Task** with an Agent           |
| Publish a whole site / directory / blog from a prompt          | [**Work**](./creating-a-work.md) |
| Have the platform keep finding new angles on a topic over time | [**Mission**](./missions.md)     |
| Park a proposed Work until you decide whether to build it      | [**Idea**](./ideas.md)           |

A Task is not exclusive to any one of those. The same Task can belong to a Work **and** carry a Mission or Idea association at the same time — these are independent, additive associations, not a single "parent" choice.

## Creating a Task

Go to `/tasks` → **New Task**, or straight to `/tasks/new`. (**Browse templates**, beside it in the page header, opens the template catalog described below.)

| Field                 | Required | What it does                                                                                                                                 |
| --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Title**             | Yes      | Up to **200 characters** — the input stops accepting more, and the API rejects anything longer. **Create** stays disabled while it is blank. |
| **Description**       | No       | Free text. Rejected with a 400 if it contains a secret-like value (API keys and similar) — credentials belong in plugin settings.            |
| **Work**              | No       | Files the Task under a Work. Attachments only work on a Work-scoped Task, so pick one here if you plan to attach anything.                   |
| **Priority**          | No       | `p0`–`p4`. Defaults to **P3**.                                                                                                               |
| **Labels**            | No       | Comma-separated. Blank entries are dropped and each label is trimmed. See the auto-derive rule below.                                        |
| **Acceptance checks** | No       | Collapsed section. Plus a **Max gate attempts** picker (_Inherit from Work_, or 1–5). Left empty, the Task inherits the Work's defaults.     |

Under **Organize**, the form also takes a **Due date**, a **Start date** (not after it) and an **Estimate (minutes)** from 0 to 525600. **Also work in** adds repositories checked out beside the Work's one when the Task runs on your machine.

A new Task is created in **Backlog** — the form has no status picker. It is given a per-account slug (`T-1`, `T-2`, …) that shows on every card, row and board tile. Slugs are numbered per account, so two accounts can each hold a `T-1`.

### Labels are derived from the title until you touch them

The Labels field mirrors the **slugified title** as you type: lowercase, every run of characters outside `a`–`z` and `0`–`9` collapsed to a single `-`, no leading or trailing hyphen. `Redesign onboarding flow` becomes `redesign-onboarding-flow`. Accented and non-Latin letters fall outside that set, so `Café update` derives `caf-update`, and a title written entirely in a non-Latin script derives nothing — type the label yourself there. The moment you edit the Labels field yourself, the mirroring stops for good and your text is used verbatim.

The derived label is also **truncated to 80 characters**, cut on a hyphen boundary where one lands past the halfway mark and with any trailing hyphen stripped. So a long title no longer produces an uncreatable Task — it produces a shortened label.

:::caution A label you type yourself is also capped at 80
The 80-character cap is enforced by the API on every label. The **New Task** form shortens a longer label you type to its first 80 characters and says so; the API rejects one sent directly, and the Task is not created.
:::

:::warning The Task chip on `/new` does not pre-fill this form
Typing a prompt on `/new` and picking the **Task** chip sends your prompt to the AI chat and drops you on an **empty** `/tasks/new`. Nothing is carried into the fields. Type the title here, or use the chat conversation it just started.
:::

:::caution On a narrow window, the AI chat panel covers the form
Below 768px — phones and split-screen — the AI chat stops being a side panel and opens as a full-screen overlay on top of the page, backdrop and all. Close it (or widen the window) if **Create** looks unreachable.
:::

### Starting from a template

**Use template** on `/tasks/templates` fills in the form for one Task. **From template** on `/tasks/new` creates a parent Task with one sub-task per step. See [Task Templates](./task-templates.md) for both, for writing your own workflow, and for steps that live in another repository.

## Priorities

Five levels, `p0` (most urgent) through `p4`, defaulting to `p3`.

**Priority is a filter, a label and the board's default order.** Cards and Table list Tasks most recently updated first. The `/tasks` board sorts each column by **Priority** by default, or by **Recently updated**. Priority does not change execution order and gates nothing.

The five levels also do not read the same everywhere. What each surface renders:

| Where                                                         | What you see                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Cards, Table, Kanban cards, and Recent Tasks on the dashboard | `P0`–`P4` — the stored value, upper-cased by CSS                               |
| The **Priority** dropdown in the `/tasks` filter bar          | `P0`–`P4`                                                                      |
| The **Details** rail on a Task's detail page                  | **Urgent · High · Medium · Normal · Low**, as a picker for the Task's owner    |
| The **Add existing Task** picker on a scope's Tasks tab       | **URGENT · HIGH · MEDIUM · NORMAL · LOW** — the same words, upper-cased by CSS |
| The **Priority** picker on `/tasks/new`                       | `P0 — urgent`, `P1`, `P2`, `P3 — default`, `P4 — low`                          |

The colour is consistent even where the wording is not: P0 and P1 are both the danger tone (P0 louder), P2 is the warning tone, and P3 and P4 are deliberately neutral so only the urgent rows pull the eye.

## Scoping a Task to a Work, Mission or Idea

There are three ways a Task ends up under a scope:

- **At create time** — the **Work** picker on `/tasks/new`. Mission and Idea have no picker on the form; they are set only by the `?missionId=` / `?ideaId=` the Tasks tab on a Mission or Idea adds for you.
- **From the scope's Tasks tab** — **New Task** carries the scope through, and **Add existing** opens a picker of your other Tasks. The picker reads up to 200 of your most recently updated Tasks, drops cancelled ones and any already on this scope, and has its own search box.
- **On the Task detail page**: the **Work**, **Mission** and **Idea** rows in the right rail are editable pickers. Changing one re-files the Task immediately.

With more than 100 entries, the Work, Idea and **Agent** pickers have a search field on top of the list: type part of a name and the server looks through all of them, also the ones the list does not show. The arrow keys, **Enter** and **Escape** work as in the list itself, and the entry you chose keeps its name in the field wherever it stands.

Each per-row overflow menu on a scoped Tasks tab also offers a detach, behind a confirmation dialog. It clears just that one owner and leaves the others alone; the Task itself survives and returns to the global list.

A scoped Tasks tab starts with the 100 most recently updated Tasks. When there are more, the end of the list says so (**100 of 240 Tasks**) and **Show more** adds the next 100. The open count, the done count and the progress at the top always cover every Task of the scope; the status pills find every Task of the scope with that status, also those that are not on the page yet. The chosen status is part of the address, so it is still there when you open a Task and go back.

:::caution A Task with sub-tasks cannot be re-filed
Changing the owners of a Task that has sub-tasks is refused: _"Task … has N sub-task(s); re-file or detach them before changing its owners so parent and child scopes cannot diverge."_ Move or detach the children first.
:::

:::note Mission and Idea can be changed after creation
Use the pickers in the detail page's right rail, or **Add existing** on a Mission's or Idea's Tasks tab.
:::

## Sub-tasks

Any Task can be the parent of others. The **Sub-tasks** section on Task detail is the checklist of its children, headed by an `n/m` counter — children already in **Done** over the total number of children.

Each row carries the child's status icon and title (a link to its own detail page, struck through once it is done), one **Agent** chip per agent assignee, an **Approval** / **Approved** badge when the child has approvers — hover it for _"x of y approvers signed off"_ — and the child's status in words.

To add one, type a title in the box at the bottom of the section (200 characters, same cap as the create form) and press **Add**. The child is created with `parentTaskId` set and inherits the parent's **whole owner tuple** — Work, Mission, Idea, Team, Agent and Goal — because the API requires parent and child to agree on every owner, not merely on one of them:

> Parent Task scope (…) must match child Task scope (…).

Two structural rules protect the tree:

- **A parent with children cannot be re-filed.** Changing its owners is refused until you move or detach the children — the caution under [Scoping a Task](#scoping-a-task-to-a-work-mission-or-idea) is the same rule seen from the parent's side.
- **Chains deeper than 64 are refused** on create: _"Parent Task chain exceeds depth 64; refusing to add child for safety."_ Re-anchor the chain closer to its root instead.

The checklist reads `GET /api/tasks/:id/subtasks`, which returns `{ data, meta: { total, doneCount } }` — the children together with their agent assignees and approval state in one call, rather than a request per row. To create a child from the API, `POST /api/tasks` with `parentTaskId` plus the parent's owners. A whole tree at once is what [workflow templates](./task-templates.md#building-a-task-tree-from-a-workflow-template) instantiate.

## Linked Tasks

The **Linked Tasks** section on Task detail shows how the Task stands to others, grouped as **Blocked by**, **Blocks**, **Related**, **Duplicate of** / **Duplicated by** and **Follow-up of** / **Followed up by**. Each row has the other Task's code, its title (a link to its page) and its status. A link made on one Task is shown on both.

The owner presses **Link a Task**, chooses the kind of link and picks one of their own Tasks. The cross at the end of a row removes the link. Everybody else who can open the Task reads the section without those controls.

- **Blocked by** holds the Task back: it cannot reach **In progress** or **Done** while the other one is open (see [What can refuse a transition](#what-can-refuse-a-transition)). The other kinds are for finding your way and hold nothing back.
- **Two Tasks cannot wait for each other**, directly or through others. The link is refused, because neither Task could start.
- **A Task you cannot open is not named.** When one of them blocks this Task, the section says how many there are.

In the API it is `GET /api/tasks/:id/links`; the routes that add and remove are in the [Tasks API](../api/tasks.md#members).

## The list, its views and its filters

`/tasks` loads **50 Tasks per page**, most recently updated first, with Previous / Next below the list once there is more than one page.

The filter bar at the top is a real form — set what you want and press **Apply** (or **Reset** to clear it):

| Filter       | Behaviour                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------- |
| **Search**   | Case-insensitive substring match against **title, slug and description**.                      |
| **Status**   | One status, or Any status.                                                                     |
| **Priority** | One priority, or Any priority.                                                                 |
| **Label**    | Matches a whole label, case-insensitively — `bug` finds a Task labelled `Bug`, but not `bugs`. |

Below the bar, a segmented control switches between three views. Your browser remembers the choice and the URL carries it as `?view=`; a browser that never chose starts on Cards.

| View       | What it shows                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| **Cards**  | A grid of cards: slug, priority badge, title, a two-line description, the status chip and up to three labels. |
| **Table**  | Slug · Title · Status · Priority · Updated.                                                                   |
| **Kanban** | One column per status, drag-and-drop, run controls and per-Task run / branch / PR / gate chips.               |

Cards and Table additionally get a row of **status pills** for quick client-side narrowing, and the count badge reads `shown / total`. Those pills disappear once you have picked a Status in the filter bar (the server already filtered) and are hidden in Kanban, where the columns are the status filter; in both of those cases the badge falls back to a plain count.

:::caution Done and Cancelled start with the last 7 days
On `/tasks`, each Kanban column loads on its own: its first 50 cards, **Show N more** for the next ones, and a count of its total under your filters. **Done** and **Cancelled** show the last 7 days unless you pick 30 or 90 days or all time. On a scoped list, such as a Mission's Tasks tab, a column shows 15 cards before **Show N more**.
:::

### Working on the board

Columns read **Backlog · To do · In progress · In review · Blocked · Done · Cancelled**.

- **Drag a card** to another column to transition it. Columns that the state machine does not allow simply refuse the drop.
- **Move →** on a card lists the same legal destinations as a menu. The arrow keys, `Enter` and `Escape` work in it, and typing a letter finds a status.
- **A refused move** puts the card back in its column and says why on the card, for example that the Task still has open blockers. The Task detail page says it too.
- **Run** dispatches the Task to an Agent (see below). With a card focused, pressing **`r`** does the same thing, except while its **Move →** menu is open.
- **Run all** appears in the Backlog, Todo and In Progress column headers only, and only while that column holds at least one card. It runs at most **20** Tasks from the top of that column. Each one reports its own outcome — one failing never stops the others — and the column prints a `started/total` summary underneath its header.
- **Waiting for you** on a card means that a question, an approval or an escalation about that Task is open in your Inbox. Click it to answer the one that has waited longest. A run that stopped on a question reads **Waiting** on its chip instead of Completed.
- **N waiting on you** above the `/tasks` board counts the Tasks with such an open decision, across all columns and under your filters. The number follows the cards: it goes down when you answered. Click it to see only those, and again to see all of them. Only your own decisions count, on the Shared and Organization tabs too.
- **2 of 6 done** on a card counts its direct sub-tasks and opens their list. A sub-task has no card of its own while its parent is on the board. It gets one when your filters leave the parent out, and when it waits for you and you show only those.
- **Show sub-tasks** gives every sub-task a card, with a chip that names its parent and opens it. The choice is part of the page address (`?subtasks=1`), so a link keeps it.
- **Show trigger Tasks** shows the Tasks a [trigger](./inbound-triggers.md) keeps off the board, each marked **Hidden**. It works in every view and for the search (`?hidden=1`).
- **Recurring Tasks** stand in one line above the columns: how many there are and when the next one runs. **Show** lists each with its rhythm and its next run, or says that it is paused or has ended. **Show as cards** puts them into the columns too (`?templates=1`), where they move from their **Move →** menu and cannot be dragged.
- **No movement for N days** marks a Task that is In progress while nothing is running for it and nothing about it changed for two days. The owner, the people assigned to it and its watchers also get one notification for each standstill.
- Cards carrying a branch, a pull request or a change count show a **± diff** affordance that opens a preview of the branch's changes.

## The Triggers tab

`/tasks` and `/tasks/triggers` are the two tabs of one surface. A **Trigger** is a standing rule that turns something happening outside Ever Works into work inside it: each one owns a signed HTTPS endpoint (or matches an ingested platform event), creates a Task from its own template on every verified delivery, assigns it to the Agent you nominated, and — unless you asked it to wait — starts the agent run immediately.

The tab lists every trigger you own: its **Mode** (`Task` or `Template`, fixed at creation), its target, an **Enabled** switch that pauses or resumes it in place, when it last fired, and its lifetime fire count. The row menu (**⋯**) holds **Fire now**, **Test fire**, **Edit**, **Rotate secret** and **Delete**, and each trigger has a detail page at `/tasks/triggers/:id` with its recent-fires log.

To create one:

1. Go to **Tasks → Triggers** (`/tasks/triggers`) and click **New Trigger**.
2. Name it, then pick the **Source** — _Webhook (signed URL)_ or _Platform event_.
3. Pick the **Mode**: _Task_ (you write the agent instructions) or _Template_ (the Task is built from a task-template slug).
4. Choose the Agent under **Assign agent**, decide whether the first Task starts automatically or waits in Backlog, and click **Create**.
5. For a webhook trigger, copy the **Webhook URL** and the **Signing secret** from the dialog — the secret is shown exactly once.

Signing a delivery, the replay window, payload contracts, title templates and the fire log are all covered in [Inbound Triggers](./inbound-triggers.md).

## Statuses and transitions

Seven statuses, with a strict lattice. Anything not in this table is refused.

| From            | Can move to                           |
| --------------- | ------------------------------------- |
| **Backlog**     | To do, Cancelled                      |
| **To do**       | In progress, Blocked, Cancelled       |
| **In progress** | In review, Blocked, Done, Cancelled   |
| **In review**   | In progress, Blocked, Done, Cancelled |
| **Blocked**     | To do, In progress, Cancelled         |
| **Done**        | In progress (re-open)                 |
| **Cancelled**   | Backlog, To do (re-open)              |

On the Task detail page every status is rendered as a button: the current one is highlighted, the legal destinations are clickable, and the rest are visibly disabled. That row is the honest picture of what you can do next.

Side effects worth knowing:

- Moving to **In progress** stamps the start time the first time it happens, and dispatches an Agent run (see [Running a Task](#running-a-task-with-an-agent)).
- Cancelling a Task in the app takes its waiting run out of the queue. When an Agent is working on the Task, the Task page asks whether to stop that run too, and the board offers **Stop the run**. An answer in the Task chat is still written.
- Moving to **Blocked** stashes the status the Task came from. When the last blocking Task reaches Done or Cancelled, the platform moves the blocked Task back to that stashed status — or to **To do** if nothing was stashed.
- Moving to **Done** stamps a completion time.

:::caution A Task blocked out of In review does not come back on its own
The automatic restore is a normal transition, so it has to be legal from **Blocked** — and Blocked can only reach To do, In progress and Cancelled. A Task that was blocked while in **In review** therefore has _In review_ stashed, the restore is refused, and the Task stays in Blocked until you move it yourself.
:::

### What can refuse a transition

| Gate                 | When it fires                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Open blockers**    | Moving to **In progress** or **Done** while any blocking Task is still open. This is an integrity rule and cannot be overridden.                                                                                      |
| **Approvers**        | Moving to **Done** when the Task requires all approvers and not all of them have approved. A Task with no approvers configured passes freely.                                                                         |
| **Red quality gate** | An **Agent** moving a Task from In progress to In review while the latest run's gate is red or skipped and the Work requires passing acceptance checks. A person moving the Task themselves is never blocked by this. |

Each person asked to approve a Task gets a notification when it moves to **In review**, and answers for themselves in the [People panel](#the-people-on-a-task) or with `POST /api/tasks/:id/approval` (`approved` or `rejected`). Nobody can answer for them, the Task's owner included, and the answer can be changed for as long as the Task is in review. After a rejection the Task stays in review, and the approver is notified again the next time it comes back there.

### Who can move a Task

A Task belongs to its owner (its **`userId`**), who can read, edit and move it. In an Organization, its visibility also lets its participants, its Team or Work members, or the whole Organization read it (the **Shared with me** and **Organization** tabs). Its user assignees, approvers and reviewers may also move it; other readers get _"Only the owner and the assignees, approvers and reviewers of a Task can move it."_ A Task you cannot read reads as _not found_ rather than _forbidden_.

Whoever can read a Task also reads its parts: the chat, the people, the linked Tasks, the checks, the sub-tasks they can read themselves, and the names of its files. What it cost, its code changes and its delivery belong to the Work, so these are for the owner of the Task and the members of its Work, as is opening a file. A colleague sees the code changes with their own account at the git provider, as on the pull request page of a Work. Every other reader is told so on the page, and the **Cost** section is left out. A sub-task you cannot read is not in the list and not in its counts. Changing a part, such as adding a sub-task or a file, stays with the owner.

That column is who the Task **belongs to**, which is a different field from who raised it. A Task an Agent creates through its own tool is recorded as agent-created but still belongs to that Agent's owner, and is reachable only by them.

Agents move Tasks too, as part of a run, and that is the one case with an extra gate: the red-gate refusal above only applies when the mover is an Agent.

:::note No screen sends the `force` override
The API accepts `force: true` on a transition to bypass the approver gate and the agent red-gate refusal (never the blocker gate). No screen in the app sends it, so a blocked-by-approvers Task has to be resolved rather than forced.
:::

## Running a Task with an Agent

**Run** on a card or beside the title hands the Task to an Agent, and so does moving the Task to **In progress**. [Running a Task with an Agent](./task-runs.md) says which Agent takes it, what [the Work's default Agent](./task-runs.md#the-works-default-agent) is for, what [moving to In progress](./task-runs.md#moving-to-in-progress) starts, and how an Agent fixes [what a reviewer rejected](./task-runs.md#when-a-reviewer-rejects-the-work).

## The people on a Task

The **People** panel on the right of the Task page lists the **Assignees**, the **Reviewers** and the **Approvers**, each of them a person or an Agent. Everybody who can open the Task sees it. An approver shows as _Waiting_, _Approved_ or _Rejected_. A reviewer shows _Waiting_ while the Task is in review, and then the answer with its time and what they asked to change.

The Task's owner adds somebody with the **+** next to a list and takes them off with the cross. The choice is the people of the Task's Organization and your Agents; a personal Task, outside any Organization, accepts only you and your Agents. What adding does:

- **A person** can open the Task from then on, also when it is private, and can [move it](#who-can-move-a-task). Removing them ends that, unless its visibility still lets them in. An assignee is notified at once, a reviewer and an approver when the Task moves to **In review**. Somebody who is both gets one notice.
- **An Agent assignee** starts when the Task [moves to In progress](./task-runs.md#moving-to-in-progress), in place of the Task's own **Agent** in the Details panel.
- **An approver** holds the Task: it cannot move to **Done** until every approver has approved. An Agent approves only a Task that has a pull request, and never its own work, so choose a person for any other Task.

When you are asked for your approval and the Task is **In review**, the panel opens with **Approve** and **Reject**. You can change your answer for as long as the Task stays in review. Nobody sees these buttons for somebody else.

An Agent asked to approve reviews each new commit of the pull request by itself. When it gives no answer, for example because it could not be started, the Task's owner gets a notice, and the panel says beside its name why. **Ask again** starts one new review of the newest commit. It counts among the automatic reviews of the Task, and once those are used up, the panel says so: ask a person to approve then.

When you are asked for a review, the panel opens with **Looks good** and **Ask for changes** in the same way. Asking for changes needs a text: the Task's owner is notified, and the next run of the Task gets it. It starts no run and moves nothing. A review is advice, so a Task moves to **Done** with or without it. Saying **Looks good** later takes your request back, unless a run already works on it. When the Task goes back to work and returns to review, you are asked again.

In the API the panel is `GET /api/tasks/:id/people`. Add with `POST /api/tasks/:id/assignees` (`assigneeType`: `user` or `agent`, and `assigneeId`), `/reviewers` or `/approvers`, and remove with `DELETE` on the same address followed by the id of the entry. A reviewer answers with `POST /api/tasks/:id/review` (`state`: `approved`, or `requested-changes` with `feedback`), always for the person who is signed in.

## The history of a Task

**Activity** at the bottom of the Task page lists what happened to the Task, newest first: who created, changed or moved it, who was asked to review or approve, and how they answered. Everybody who can open the Task sees the whole list, with the name of the person or the Agent of each row. What the platform did by itself, such as a move after a merged pull request, says **Automatic**.

A row says that a text was changed, not what it said before. In the API the list is `GET /api/tasks/:id/activity`; each row has an `actor` with `kind` and `name`, and only your own rows carry the old and new values in `details`.

## Watching a Task

Press **Watch** next to the title of any Task you can open. You then get an in-app notification when it changes status, is blocked or is due soon, also when you have no part in the work. The notification names the person or the Agent that moved the Task, or says that it was moved automatically, for example after its pull request was merged. The number on the button is how many people watch the Task. Press **Unwatch** to stop.

Watching never lets you see more: when the owner makes the Task private, it is closed to you and its notifications stop. Somebody who was added as a watcher by an [integration](./api-keys.md#integration-keys) is different: they can read the Task at any visibility, and the page asks them to confirm before they stop watching a Task they could not open otherwise. When an integration sets the list of watchers, it adds and removes its own people. Whoever pressed **Watch** stays on the list until they press **Unwatch** or leave the workspace.

Nobody becomes a watcher by being assigned, by posting or by creating the Task. In the API it is `GET /api/tasks/:id/watchers`, `POST /api/tasks/:id/watch` and `DELETE /api/tasks/:id/watch`, always for the person who calls.

## Linking a pull request you opened yourself

A pull request opened by a run of the platform is linked to its Task automatically. One opened any other way — by a person, by an agent outside a run, by another tool — is linked when it **names** the Task:

- put the slug in the **title** in square brackets: `fix: guard the empty list [T-123]`; or
- start a line of the **body** with a closing keyword and the slug: `Closes T-123`, `Fixes T-123` or `Resolves T-123` (any case, an optional colon).

A slug mentioned in passing (`see T-123`), or one inside a code block or an HTML comment such as a pull request template's placeholder, does not count.

What happens, for a pull request in the repository the Work keeps its Tasks in:

- When the pull request is **opened, edited or reopened**, it becomes the Task's pull request, so the PR status, the CI chips and the review flow pick it up. The Task's branch is not set. This needs a pull request opened by an owner, member or collaborator of the repository, from a branch of that repository: on a public repository anyone can put a slug in a title, so a pull request from a fork or an outside author is not linked while it is open.
- When it is **merged**, whoever opened it, the Task moves to **Done** and one system line in the Task chat names the pull request and the merge commit (merging already takes write access). The move starts no Agent run; the gates in [What can refuse a transition](#what-can-refuse-a-transition) still apply, and a Task they refuse stays where it is with its pull request linked.
- A pull request **closed without merging** changes nothing.

The slug must be a Task of **your own** in a Work whose Task repository this is: a slug from another Work or another account is ignored. A Task that already has a different pull request keeps it, a pull request another Task already carries is not taken from it, and a Task that is already Done or Cancelled is left alone. A redelivered event changes nothing a second time.

## Acceptance checks (quality gates)

A Task can declare its own acceptance checks — commands that must exit `0` before an Agent's work on it counts as finished. Declare them in the collapsible **Acceptance checks** section on `/tasks/new`, or edit them later in the **Checks** section on Task detail.

Leave the section empty and the Task inherits the Work's `checkDefaults` untouched. **Max gate attempts** (_Inherit from Work_, or 1–5) caps how many times a red gate sends the Agent back to fix it **within a single run**. When the cap is reached that run stops retrying and finalizes with its gate still red; the Task's own status is not changed by the budget.

:::caution A Task holds at most 20 checks
The API rejects more than **20** acceptance checks on a Task, on create and update. The editor keeps adding rows, then save stops with _"A Task can have at most 20 checks; this one has N. Remove some, then save."_
:::

The full model — how a Task's checks merge over the Work's defaults, what `off` / `warn` / `required` mean, and how to read a gate result — is in [Quality Gates](./quality-gates.md).

## Settled decisions this Task may re-open

Task detail carries one panel you never configure: an amber banner, between the status row and the description, listing the **accepted decisions** in the Work's Knowledge Base that this Task appears to re-litigate. It renders only when there is something to say — on the overwhelming majority of Tasks it is silent.

The check is deterministic: a term-overlap heuristic (`term-overlap/v1`, no model call, no embeddings) run over the Task's title and description against the `class: decision`, `status: accepted` documents in that Task's Work KB. Each hit is tagged **Strong match** or **Possible match**, shows the terms it shares with the decision and the decision's rationale, and links straight to the document so you can read the call before spending a run re-arguing it. The banner re-runs whenever you save the title or the description.

:::note Advisory only — nothing is blocked
No Task action is gated, disabled or refused by this panel; it exists so you learn the question is already settled _before_ the work starts. If the call genuinely has changed, supersede the decision rather than working around it — see [Decisions & the Memory Review Queue](./memory-decisions.md).
:::

The same report is available at `GET /api/tasks/:id/decision-conflicts`, which answers `{ conflicts, scanned, heuristic }`; an empty `conflicts` array is the normal case.

## Mentioning somebody in the chat

Type `@` in the chat of a Task and pick a name: people who can already read this Task and, on your own Tasks, your Agents. Go through the list with the arrow keys, pick with Enter or Tab, close it with Escape. The message then carries the short name, such as `@paul-martin`.

- A **person** you mention gets a notification that links to the Task. You get none for mentioning yourself, and correcting a message only tells the people you add.
- An **Agent** you mention answers in the chat. The answer appears by itself while the page is open.
- A name of somebody who cannot read the Task stays plain text, and that person is not told. Share the Task with them first.

The page opens with the newest 50 messages. **Show earlier messages** above them brings the ones before.

### Sending files in the chat {#files-in-the-chat}

On a Task that is filed under a Work you can send files with a message: pick them with the paperclip, drop them on the message field or paste a screenshot. A file needs no text beside it. Its name and size stand below the message, a picture shows small, and everybody who can view the Work opens it with a click.

- The files are stored with the Work, under the same rules as the **Attachments** of the Task: adding one takes the right to edit the Work, and the same sizes and types are allowed. They do not appear in the list of attachments.
- When a file is refused, it stays above the button with the reason and is not sent. When the message itself cannot be sent, its text and files stay, so you can send it again.
- An Agent you mention, also one that is at work on the Task right now, and an Agent that waits for your answer are told the name, type and size of each file, and open the ones they need [in the same way](#files-for-the-agent). A file that is gone is still named to them.
- A question of an Agent is answered by a text, not by a file alone.
- In the API, `attachments` of `POST /api/tasks/:id/chat` takes the ids of uploads of that Work.

### Correcting your message

For 5 minutes after you sent it, your own message has **Edit** below it. Change the text and press **Save**: the message then says _edited_, and its files stay. When the 5 minutes run out while you type, your text stays in the field, so you can copy it into a new message. A correction starts nothing: an Agent you add while correcting does not answer, mention it in a new message. In the API it is `PATCH /api/task-chat-messages/:id`.

## Editing a Task afterwards

The detail page can edit the **title**, the **priority**, the **labels**, the **description** (inline, with Save/Cancel), the **Work**, the **Mission**, the **Idea**, the extra repositories (**Also in**), the **Agent**, the **acceptance checks** and attempt budget, the **Task isolation** override, and the **recurring** schedule.

- **Title**: click it, type, and press `Enter` or **Save**. `Escape` or **Cancel** brings the old title back. A title is one line of up to 200 characters and cannot be empty.
- **Priority**: pick another one in the **Details** panel. It is saved at once.
- **Labels**: type one in the **Details** panel and press `Enter` or **Add**, or several with commas between them. The cross on a label removes it. A label another person or an Agent added in the meantime stays.

When a change is refused, the page says why and shows the old value again; a refused title stays in the field, so you can correct it. Only the Task's owner has these controls, everybody else who can open the Task reads the three as text. In the API it is `PATCH /api/tasks/:id`, where `labels` replaces the whole list.

Attachments require a Work: the upload control is disabled on a Task that is not filed under one, and the API refuses the attach.

### What the Agent does with the files {#files-for-the-agent}

An Agent that works on the Task is told the name, type and size of each file attached as input, and opens the ones it needs with its `getAttachedFile` tool. Attach a price list, ask for the pricing page, and the Agent reads the prices from the file. Files marked as a result are not listed.

- It reads the text of PDF, Word, Excel, PowerPoint, CSV, HTML, Markdown, JSON, YAML, XML and plain text files, up to 25 MB each. A long file comes in parts of 20,000 characters. Of a document, table or page with more than 1 MB of text it gets the beginning, and the last part says that the rest is missing.
- A picture or a scan has no text to read. The Agent says so: paste the part that matters into the description or the chat.
- It opens the files of the Task it works on, and those sent in its chat, only while the person the run belongs to can see the Task and view its Work.
- It is also told of the files of the Task's [Mission](./missions.md#attachments) and Idea, and of the ones on its own page, and opens them in the same way.
- A sub-task gets the files of the Task above it too, up to three Tasks up. Put the price list on the main Task once, and the Agent of each part can read it. A Task above that belongs to somebody else or to another Organization stays closed.
- A run on one of your own computers still gets the names only.

## Scheduling a Task: Run once, Scheduled, Recurring

The **Schedule** panel in the Task detail right rail is a single control with three mutually exclusive modes:

| Mode          | What it means                                                                                                            | What it stores                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **Run once**  | The default. No schedule at all — the Task runs when you or an Agent dispatch it.                                        | Nothing.                                                         |
| **Scheduled** | One-shot. **This** Task runs once, automatically, at an instant you pick. No clone is made.                              | `scheduledAt`, plus `scheduleClaimedAt` once the slot has fired. |
| **Recurring** | A template that spawns a fresh instance per occurrence — the panel described in [Recurring Tasks](./recurring-tasks.md). | `recurrenceRule` or `recurrenceCron`, plus the next occurrence.  |

Picking a mode only decides which panel is on screen; the modes are enforced as exclusive server-side, so the radio cannot arm two at once.

### Scheduled (one-shot)

1. Open the Task and find **Schedule** in the right rail.
2. Click **Scheduled**.
3. Pick a date and time under **Run at** — a local-time picker; the platform stores the instant.
4. Click **Schedule**. The panel then reads **Armed for** your time, and **Dispatched at** the moment the slot actually fired.
5. **Remove schedule** clears the slot and returns the Task to **Run once**. A Task still carrying a slot also says _"Still scheduled for …"_ under **Run once**, with the same clear button, so a forgotten schedule cannot hide behind the mode you are looking at.

A time that is not in the future is refused twice over — _"Pick a time in the future."_ in the picker, and `runAt must be in the future.` from the API. Re-saving a new time **moves** the existing slot rather than adding a second one, and clears the previous claim so the dispatcher picks up the new instant.

A dispatcher runs every minute, scans the Tasks whose `scheduledAt` is due, claims each slot exactly once — so two workers can never double-fire it — and dispatches the Task through the same gated path a board **Run** uses. Agent resolution matches the move-to-In-progress fan-out: the Task's **Agent assignee** rows when it has any, otherwise the Task's own **Agent**. With neither, nothing runs and you get a `task_run_no_agent` notification instead of a silent skip.

A **Cancelled** or **Done** Task is never dispatched: its slot is ignored when it comes due, so cancelling a scheduled Task means its run never starts. The slot itself is left in place, so a Task you reopen after its time has passed is picked up on the next tick; use **Remove schedule** first if you do not want that.

:::caution One-shot and recurring are mutually exclusive
Scheduling a one-shot run on a recurring template is refused — _"This Task is a recurring template — stop the recurrence before scheduling a one-shot run."_ The panel says so before you try. Demote the recurrence first.
:::

:::note A one-shot slot is not in Activity → Schedules
The **Schedules** view at `/activity` gathers _recurring_ Tasks (alongside agent heartbeats, Work schedules, Mission ticks and the rest). A one-shot `Scheduled` Task is not one of its sources, so the Task's own **Schedule** panel is the only place its armed time is shown.
:::

API: `POST /api/tasks/:id/schedule` with `{ "runAt": "<ISO datetime>" }`, and `DELETE /api/tasks/:id/schedule` to clear it. `PATCH /api/tasks/:id` also accepts `scheduledAt`, where the three states are distinct: absent leaves the schedule untouched, `null` clears it, and a string (re-)schedules.

## Recurring Tasks

A recurring Task is a template that starts a fresh copy of itself on a schedule: [Recurring Tasks](./recurring-tasks.md) explains how to set one up, what each copy inherits and how to limit how many are open at a time.

## Starting unblocked Tasks automatically

A Task tree instantiated from a template is a graph: sub-tasks wait on each other through blockers.
Nothing used to walk that graph — when a blocker finished, the sub-task behind it sat in **To Do**
until somebody dragged it. The **task-graph fan-out** does that walk on the same per-minute tick as the
recurring and scheduled scans.

**It is off by default.** This is the only thing on the platform that starts work nobody clicked, so an
operator has to switch it on with `TASK_FANOUT_MAX_STARTS_PER_OWNER` (a positive number; `0` — the
default — means the driver starts nothing at all). Note the inversion: on the concurrency valves
`AGENT_MAX_CONCURRENT_RUNS_PER_WORK` / `_PER_ORG`, `0` means "no ceiling"; here it means "no starts".
`TASK_FANOUT_SCAN_LIMIT` (default `50`) bounds how many To Do Tasks one tick looks at.

When it is on, one tick starts a Task only when **all** of the following hold:

- it is in **To Do**, not hidden from the board, not a recurring template, and not a scheduled one-shot
  (those belong to the other two scans);
- it has **no open blocker** — a blocker counts as open until it is Done or Cancelled, exactly as the
  board's own blocker gate defines it;
- an agent is bound to it, by an assignee or on the Task itself. A Task with no agent is a human's
  Task and is never auto-started;
- it has **never been run**. "Still in To Do" is not the same as "never started": the board's **Run**
  button, the recurring scan and a Goal's iteration loop all start a run and leave the card in To Do.
  A Task that already has a run — even a finished one — is left alone, so the fan-out can never
  re-run somebody else's work or push a Goal past its own iteration ceiling. Re-running a Task after
  its run finished stays a human decision;
- it is not a Goal's iteration Task and not an instance of a recurring Task. Those belong to the Goal
  loop and the recurring scan respectively, each with its own ceiling;
- the owner has not reached the per-owner bound for this tick, and the run admission gates admit it.

Every start goes down the ordinary dispatch path, so the global stop flag, the per-Work and per-org
concurrency valves, the plan entitlement, the credits precheck and the agent's own budget all apply
unchanged. A refusal from any of them leaves the Task in **To Do** — it is a candidate again on the
next tick, never consumed. While the global stop flag is set the fan-out starts nothing at all.

## Deleting a Task

**Delete** on the detail page opens a confirmation dialog naming the Task's slug. Nothing happens on the first click; the deletion runs only when you confirm, and you are returned to `/tasks`.

## Related

- [Creating a Work](./creating-a-work.md) — the scope most Tasks are filed under.
- [Missions](./missions.md) and [Ideas](./ideas.md) — the other two things a Task can be associated with.
- [Agents](./agents.md) — what actually executes a Task.
- [Quality Gates](./quality-gates.md) — the acceptance checks a Task declares.
- [Task Isolation](./task-isolation.md) — the per-Task branch an agent run works on.
- [Merge Policy](./merge-policy.md) — what happens to that branch afterwards.
- [Task Templates](./task-templates.md): start one Task or a whole tree from a template.
- [Recurring Tasks](./recurring-tasks.md) — a Task that repeats on a schedule.
- [Inbound Triggers](./inbound-triggers.md) — the Triggers tab: rules that create a Task every time something outside the platform happens.
- [Decisions & the Memory Review Queue](./memory-decisions.md) — the accepted decisions the Task detail banner checks against.
- [Activity](./activity.md) — the Schedules view, where a recurring Task is listed alongside every other timer in your account.
- API reference: [Tasks API](../api/tasks.md).
