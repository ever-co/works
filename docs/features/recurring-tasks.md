---
id: recurring-tasks
title: Recurring Tasks
sidebar_label: Recurring Tasks
---

# Recurring Tasks

A **recurring Task** is a template: on the schedule you give it, it starts a fresh [Task](./tasks.md) with its own run, branch and pull request. Use one for work that comes back, such as a daily check of your docs or a weekly dependency update.

## Making a Task recurring

:::note Where the recurring panel lives
It is the **Recurring** mode of the [Schedule panel](./tasks.md#scheduling-a-task-run-once-scheduled-recurring) — on a Task that does not repeat yet, click **Recurring** in the right rail to reveal it.
:::

The **Recurring schedule** panel in the detail page's right rail turns a Task into a template. **Promote to recurring** opens the picker: a frequency of Daily, Weekly, Monthly, a custom RRULE or a **Cron expression** (five fields, in UTC), an optional end date, and an optional maximum number of occurrences (1–9999). It shows the rule it will send as a preview, and refuses to save an invalid one — or one that yields no future occurrence. The times are in the time zone you chose in **Settings**, or in the one of your browser when you chose none; you can type another one.

The platform then spawns instances on that schedule, each pointing back at the template. **Demote to one-off** turns the template back into a plain Task, behind a browser confirmation; existing instances stay, and no new ones spawn.

On the [Task board](./tasks.md#working-on-the-board), recurring Tasks are listed in the line above the columns, and the Tasks they create are ordinary cards.

## What an instance inherits

Each instance is a copy of the template's identity and its **run settings**, so a scheduled fire and **Run now** start from the same setup:

- **Extra repositories** (`extraRepos`), including each entry's `mountDir` and `writable` flag. A repository set to `writable: false` is mounted read-only on every instance: the run can read it (for example a product repository that a docs loop must check its pages against), but nothing in it is committed or pushed, and it never gets a pull request. An instance gets its own copy of the list, so editing an instance's repositories never changes the template, and editing the template changes only instances spawned afterwards.
- The **Task isolation** override, the **acceptance checks** and the **attempt budget**.
- The **assignees**, the **reviewers** and the **approvers**. Every approval starts open, so an instance waits in review until its approvers have said yes, also when they approved the one before.
- The **files** somebody attached to the template, before the run starts. A file a run handed back stays with the Task it belongs to. Taking a file off an instance leaves it on the template and on the other instances.

Not copied, because they describe one piece of work rather than every spawn: the due date, start date and estimate, and the fields the platform writes itself (origin, delegation depth, hidden-from-board).

## At most N open at a time

Every fire of a recurring template spawns a **new** instance with its own run, branch and pull request. Without a limit, a daily loop opens a pull request every day however many of yesterday's are still waiting for review. **At most open at a time** in the same panel caps that: with a limit of `3`, a scheduled fire while three earlier instances are still open is **skipped**.

- **Blank means no limit.** That is the default, and every template that existed before the setting fires exactly as it always did. On a template that is already recurring, the field saves on its own and leaves the cadence and the next fire untouched. A whole number from 1 to 100.
- **What counts as open.** An instance is open while any of these holds:
    - a run of it is queued or running, and that run started (or, never started, was queued) in the **last 7 days**. That includes a run waiting on your answer and a run held behind a paused Agent, the global stop switch or a fleet usage limit: the run sweeper never reaps those, so they stop counting a week after they started instead;
    - it is not Done or Cancelled, its pull request is open or a draft, it is still on the template's Work, and the PR-status sweep read the pull request in the **last 7 days**. While the sweep keeps confirming it, this has **no time limit**: an unreviewed pull request is exactly the backlog the limit is for, so merging or closing it (or cancelling the instance) is what frees the slot;
    - it is not Done or Cancelled, its pull request is open or a draft, and the instance **changed** in the **last 7 days** (a person or a run wrote it). The PR-status sweep's reads do not count as a change, so this covers an instance the sweep does not read on the template's Work: one taken out of its Work or moved to another Work, an instance of a template with no Work, or one whose reads keep failing;
    - it is not Done or Cancelled, has no pull request yet (or one the PR-status sweep has not read), and was spawned in the **last 7 days**;
    - it is not Done or Cancelled, its pull request was **closed without merging**, and it changed in the **last 24 hours**, counting the read that saw it close (the same hold a Mission's open-Tasks cap uses);
    - it is not Done or Cancelled, the git provider keeps answering **"not found"** for its pull request (see below), and the instance changed in the **last 24 hours**. The platform keeps re-reading such a pull request, so those reads do not extend the hold.
- **What frees a slot.** Merging the pull request frees it at once, and so does moving the instance to Done or Cancelled. A pull request closed without merging frees it a day later; one the provider keeps answering "not found" for frees it a day after the instance last changed (at once if that was more than a day ago). These end by themselves within a week, even if nobody touches them: a run that has been waiting or held for 7 days, an instance that failed without opening a pull request, and an open pull request the sweep does not read on the template's Work (an instance taken out of its Work or moved to another one, or reads that keep failing).
- **What does not end by itself.** Only an open pull request on the template's Work that the sweep keeps reading as open: that is the review backlog the limit is for. Merging or closing it, **cancelling the instance** or **forcing Run now** frees the slot, and the daily `schedule_skipped` row names it.
- **A "not found" pull request.** A git provider also answers "not found" while the connection cannot see a private repository (for example while the app's repository access is being edited), so a single answer changes nothing: the sweep asks again over the next half hour. Only once the provider has kept answering "not found" for **30 minutes, counted from its first such answer**, does the Task's pull request show **not found**, without its old checks. That holds however long the pull request went unread before that first answer, so a pause of the sweep never turns one answer into **not found**, and a successful read in between starts the 30 minutes again. The PR-status sweep then re-reads it every **6 hours** instead of every few minutes. When the pull request can be seen again it is open (or merged, or closed) once more, and everything the sweep does resumes: a merged one completes its Task. The sweep is the only thing that re-checks it (`GET /api/tasks/:id/pr-status` serves it from the cache), and a new pull request on the Task starts over. Its branch is never cleaned up while the Task is not Done or Cancelled.
- **A pull request the platform cannot read.** When a read fails (the owner's git connection was removed or lost access, the provider refuses or is down), the Task keeps showing its pull request as last read: a failed read is never taken as "not found" and never changes its state. The sweep asks again after as long as the pull request has gone unread, from the next tick doubling up to once every **6 hours**, so one account's failing reads never hold up anyone else's pull requests. A **rate limit** pauses the owner's pull-request reads made with the same credential (their own git account, one app installation, or the platform's storage) until the provider's reset; reads with the owner's other credentials go on, and a pull request already due later stays due later. The first successful read puts the pull request back on the usual schedule; `GET /api/tasks/:id/pr-status?refresh=true` asks at once, and without `refresh` it serves the cache while a read is backing off. For this limit such an instance is an open pull request whose reads keep failing (see above).
- **What a skip does.** The slot passes: the next fire is computed as usual, but the occurrence count does not move, so a **Max occurrences** cap still gets every fire it promised. The template's activity gets a `schedule_skipped` row (_"Skipped: 3 instances still open (T-12, T-15, T-18); at most 3 at a time."_) on the first skip of a stall, then on the first skip of each UTC day the stall lasts, so a long stall shows up every day without a fast schedule writing a row per minute. **Activity → Schedules** shows **Skipped** with the time of the latest skip in the row's last-run column. That goes away when an instance is spawned again (by the schedule or by **Run now**, forced or not) or when the limit is cleared.
- **Run now** honours the limit too: at the limit it answers _"At most 3 instances of this schedule may be open at a time, and 3 instances are still open (…)"_ (`409 SCHEDULE_TOO_MANY_OPEN`, with the open instances in the body). From **Activity → Schedules** and from a computer's **Schedules** tab you are asked whether to run it anyway; through the API send `{ "force": true }` to `POST /api/tasks/:id/recurring/run-now` (any other body fields are ignored, as before). Forcing bypasses only this limit, never the refusal for a fire whose previous run is still queued or running.

Two dispatchers can never both slip under the limit: a scheduled fire under a limit counts, claims its slot and inserts the instance while holding the same per-template claim **Run now** holds. A tick that arrives while the claim is held leaves the slot due for the next minute, and then counts what the holder spawned; a **Run now** that arrives while a tick holds it is refused as already running.

API: `POST /api/tasks/:id/recurring` takes `recurrenceMaxOpenInstances` (a whole number 1–100, or `null` for no limit; left out, the template keeps its limit). A body consisting of `recurrenceMaxOpenInstances` alone updates just the limit of a Task that is already recurring; any other recurrence field without a cadence is still a 400. The Task read returns `recurrenceMaxOpenInstances` and `recurrenceSkippedAt`. Stopping the recurrence clears both.

## When it keeps failing

A recurring Task counts the fires that **failed in a row**. A fire counts once, however often its run was tried, and a fire that works sets the count back to zero. A run somebody cancelled counts as neither. When a Task starts more than one Agent, the fire has failed if one of them failed, whichever ended last, and it has worked once all of them are done and none ended with a failure. A schedule that paused itself keeps its count and its last error until somebody resumes it, also when the failed run is tried again and works. A schedule that starts Agent sessions on a computer counts the same way; a session that could not start because the computer was offline is not counted.

- **After 2 failures in a row** you get one notification with the name of the schedule and the last error. It opens the Task of the failed run.
- **After 5 failures in a row** the schedule **pauses itself**, so it stops starting runs that cost credits and fail. You get a second notification, and the template's activity gets a `schedule_auto_paused` row.
- **Resuming.** In **Activity → Schedules** the row says _"Paused after 5 failures in a row"_, shows the last error and has a **Resume** button. The **Recurring schedule** panel on the page of the Task shows the same. Fix the cause first: resuming sets the count back to zero, keeps the cadence, and starts at the next time that is due.

You can turn these notifications off, or send them to another channel, under [Notifications](./notifications.md): they are the event **Recurring Task keeps failing**.

## Pausing it yourself

The owner of the Task finds **Pause** in the **Recurring schedule** panel and in the menu of its row in **Activity → Schedules**. While it is paused, the panel says since when and shows no next date. **Resume** starts it again at the next time that is due; the times that passed in between are not made up for.

## Copying it or giving it to another Agent

Both are in the menu of the row in **Activity → Schedules**.

- **Duplicate** makes a second recurring Task named `<name> (copy)` with the same instructions, checks, repositories, cadence, options, files, assignees, reviewers and approvers. It has none of the run history, and it starts **paused**: change what you need, then resume it. An end date that has already passed is left out of the copy.
- **Reassign to another agent** asks which Agent runs it from now on. That Agent replaces every Agent the schedule had; people stay assigned. The instructions, the cadence and the next run stay the same. Archived Agents are not offered.

A recurring Task that runs as a session on a computer keeps its Agent, because only the Agent of that computer can start the session. You can still duplicate it. Schedules that come from something else, such as an Agent heartbeat or a Work's own schedule, have no form of their own to copy: the menu says so.

## Related

- [Tasks](./tasks.md) — everything a single Task can do, including a run at one chosen time.
- [Activity](./activity.md) — the Schedules view, where a recurring Task is listed alongside every other timer in your account.
- [Missions](./missions.md) — a standing goal that files its own Tasks on a schedule.
- API reference: [Tasks API](../api/tasks.md).
