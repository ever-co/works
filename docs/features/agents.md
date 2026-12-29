---
id: agents
title: Agents (Your AI Employees)
sidebar_label: Agents
description: Named, persistent AI workers with a scope, heartbeat, budget, guardrails and a tabbed workbench — how to create, run, rehearse and drive them from the dashboard, the platform chat and the REST API.
---

# Agents (Your AI Employees)

An **Agent** is a named, persistent AI worker you create inside Ever Works — a "CEO", a "VP of Engineering", a "Researcher", a "PR Reviewer". Agents are how Ever Works stops being a one-shot builder and starts behaving like a team that keeps working: they run on a schedule, react to tasks, write content, improve code, and hand work to each other — 24/7, on the Missions, Ideas, and Works you give them.

If a [Work](./creating-a-work.md) is the thing being built and a [Mission](./missions.md) is the goal, an **Agent is the worker** that pushes both forward when you're not watching.

## The Work Agent vs. your own Agents

Ever Works ships with two complementary layers:

| Layer                     | What it is                                                                                               | When it runs                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Work Agent** (built-in) | The platform-managed engine that turns a Goal into [Ideas](./ideas.md) and Ideas into Works. Zero setup. | Always available — the default zero-friction path.       |
| **Agents** (you define)   | Named specialists you create, scope, and give a personality, a budget, and a schedule.                   | Optional, advanced — for users who want a standing team. |

The Work Agent stays the easy on-ramp. User-defined Agents are the layer you reach for when you want a _standing organization_ — a CEO that keeps every Mission on-roadmap, a Researcher that files findings every morning, a Reviewer that triages incoming community PRs.

## What an Agent has

Every Agent carries:

- **An identity** — a `name`, an optional `title`, and a `capabilities` description that says what it's for.
- **A scope** — exactly one of **Tenant**, **Mission**, **Idea**, or **Work**. Scope decides where the Agent shows up and what it's allowed to act on.
- **A provider + model** — follows the workspace's [default model](./settings-map.md#one-default-model-for-all-your-agents) until you choose one for this Agent. The **Settings** tab shows which of the two applies and lets you switch back.
- **A heartbeat** — an optional cron cadence so the Agent wakes up and decides what to do next, even with nothing assigned.
- **A budget** — a per-Agent spend cap (hourly / daily / weekly / monthly / unlimited). Its owner sets or removes it on the **Budgets** tab or with `PUT /api/agents/:id/budget`.
- **A permission set** — granular flags (`canAssignTasks`, `canEditAgentFiles`, `canCommitToRepo`, `canCreateAgents`, `canCallExternalTools`, …) that gate what tools the Agent may call. Every flag defaults to `false`.
- **An avatar** — initials, a curated icon, or an uploaded image.
- **Files** — the **Attachments** on its Dashboard, such as a style guide. The Agent is told of them in every run and opens the ones it needs; a run on your own computer gets only their names. An Agent that belongs to a Work does not use them in a Task outside that Work, and no Agent uses them in a run on an App Work.

### Agent scope

```mermaid
flowchart TD
    T[Tenant-scoped Agent<br/>e.g. CEO — available everywhere]
    M[Mission-scoped Agent<br/>e.g. Catnip Researcher — one Mission]
    I[Idea-scoped Agent<br/>scoped to a single Idea]
    W[Work-scoped Agent<br/>e.g. Blog Editor — one Work]
    T --> M --> I --> W
```

A **Tenant-scoped** Agent (like a CEO) is available across everything you own. A **Mission-scoped** Agent only appears inside that Mission. A **Work-scoped** Agent only acts on its one Work. An Agent can only create or assign work to scopes equal to or narrower than its own.

Every run is told what that scope is about: the name and the description of the Agent's Mission, Idea or Work, or of the ones its Task belongs to. A long description is cut to about 2,000 characters, with a note that says how much was left out. A Tenant-scoped Agent gets one only through its Task. A Task that an Agent does on one of your own computers gets the ids, not the descriptions yet.

## Agents as an organization

Because Agents can create tasks for other Agents, you can model an actual company. A tenant-scoped **CEO** keeps the roadmap coherent; a **CTO** owns the technical Works; a **Lead Engineer** ships code; a **Researcher** feeds Ideas. They collaborate the way a real team does — through tasks and shared context, not magic.

Ready-made Agent definitions (CEO, CTO, and more) ship as templates from the [`ever-works/agents`](https://github.com/ever-works/agents) repository, and [Mission Templates](./mission-templates.md) can pre-declare the Agents a Mission needs so a brand-new Mission arrives already staffed.

## Agent definition files

An Agent's brain is five files. Today every Agent keeps them in the database, whatever its scope:

| File           | Purpose                                            |
| -------------- | -------------------------------------------------- |
| `SOUL.md`      | Who the Agent is — personality, principles, voice. |
| `AGENTS.md`    | Operating instructions and house rules.            |
| `HEARTBEAT.md` | What to do on a scheduled tick.                    |
| `TOOLS.md`     | Which tools the Agent leans on.                    |
| `agent.yml`    | Metadata (provider, idle behavior, avatar, …).     |

Every Agent keeps these in the database and serves them through `GET` / `PUT /api/agents/:id/files/:name`. You edit them in the Agent's **Instructions** tab (a five-tab markdown editor with autosave). **Earlier versions** in that tab lists what a file said before, who wrote it and when, shows what changed, and brings a version back; the last 20 versions and everything from the last 30 days are kept. If a file changed while you were writing in it, the editor keeps both texts and lets you compare them before you choose one.

Below the text a meter says how long the file is, which limit applies, and when a part of it is skipped. `TOOLS.md` may take 1,500 tokens together with the list of what the Agent may do; the other files share one limit of 12,000 tokens with everything else the Agent reads. A text that is too long loses its beginning, so put what matters most at the end or shorten it. **Show the skipped part** marks what the Agent never sees. **Everything the Agent reads in a run** lists each section with its own limit. The numbers come from the saved text, so no run is needed, and they are for a scheduled run: a Task or a chat adds its own text. `agent.yml` holds settings and is not read as text.

The platform never auto-rewrites them — an Agent can only propose edits to its own files, only when `canEditAgentFiles` is on, and nothing changes until you approve the edit in your Inbox.

## Heartbeats — what an Agent does on an idle tick

Set a `heartbeatCadence` (a cron expression, or `manual`) and the Agent wakes on schedule. A tick is **idle** when no open Task is assigned to the Agent: it is not an agent assignee of any open Task, and no open Task without an agent assignee names it as its own Agent. Done and Cancelled Tasks do not count. What the Agent does on an idle tick depends on its **Idle behavior** (`idleBehavior` in `agent.yml`, or the Agent's Settings):

- **`propose`** (default): the Agent is asked _"What's the next action you should take? Choose ONE."_ and may create a Task (self-assigned or for another Agent in scope), comment on an open Task it is part of, propose an edit to one of its own definition files to capture a learning (you approve it in your Inbox), or observe and do nothing this tick.
- **`observe`**: the Agent only reads. It is offered its reading tools and nothing else, so it cannot create Tasks, comment, edit its files or change anything on that tick, and the run log lists the tools that were held back. It still calls the AI provider.
- **`noop`**: the tick is skipped. No run starts and no AI call is made. The next heartbeat moves to the following slot, and the Agent's last run stays the last heartbeat that actually ran.

A tick with assigned work, **Run now**, and Task or chat runs always behave like `propose`, whatever the setting. This is the loop that makes Ever Works _keep going_.

### Choosing the schedule

**Heartbeat cadence** on the Agent's **Settings** tab offers **Manual**, **Hourly**, **Every 6 hours**, **Daily at 09:00**, **Weekly on Monday** and **Monthly on the 1st**, and accepts any other five-field cron expression. Times are UTC.

- **It needs an upcoming time.** A schedule with none in the next 400 days, such as `0 9 30 2 *` (30 February), is refused when you save it, and the API answers `400`. A schedule on 29 February looks eight years ahead instead, so it is kept when the next leap day is more than a year away.
- **A change during a run waits for the run.** The Agent takes its next heartbeat from the new schedule when the run ends.
- **A schedule that runs out pauses the Agent.** Once no upcoming time is left, the Agent is paused, and its **Activity** shows the pause. Choose another schedule, then resume it.

### Agents without a heartbeat, and the last run

A heartbeat is optional. Many Agents have none on purpose — for example Agents that work through **recurring Tasks** (heartbeat runs execute on the cloud worker, never on a fleet computer, while a recurring Task can run anywhere). The Agent card on the Agents tab says what drives each Agent:

- **Heartbeat: `<cadence>`** — the Agent has a heartbeat cadence (`manual` counts as none).
- **Runs on schedule · next `<time>`** — no heartbeat, and at least one of your **active** recurring Tasks is assigned to it (as an agent assignee, or as the Task's own Agent when the Task has no agent assignee). The time is the soonest next fire among those Tasks. Paused, ended and exhausted schedules do not count, and only your own Tasks are counted, so a shared Agent never reveals someone else's schedule.
- **Runs when assigned** — one of **your** Agents with no heartbeat and none of your active recurring Tasks: it runs when work is assigned to it, or when you start it. A teammate's Agent that none of your Tasks drive shows nothing here — its owner's Tasks may drive it, and you cannot count those.

Under that, every card shows **Last run `<time ago>` · `<status>`**: the Agent's most recent run that has **ended**, of any kind — a cloud Task run, a fleet run, a heartbeat, a chat reply, a cancel, or a run the stuck-run sweeper reaped or parked. The time is when it finished; the status is how (`completed`, `failed`, `cancelled`). It is read from the Agent's runs, for the whole list page at once. A run still in progress is not a finished run: the status already says **Working**. The tile **Last run** on the Agent's **Dashboard** tab shows the same run, which `GET /api/agents/:id` also sends as `latestRun`; the line below the tiles says how the last heartbeat run ended.

:::note `lastRunAt` is the heartbeat's
The Agent's own `lastRunAt` / `lastRunStatus` fields (on `GET /api/agents/:id`, and on the Schedules page's heartbeat rows and Home's Today) keep meaning the **heartbeat's** last run — only the heartbeat claim and release write them. While a run is going, those two pages read `running` instead of the result of the run before it. The card's "Last run" is a separate value, `latestRun`, on the Agents list response. The Agent's **Dashboard** tab shows the heartbeat's result, which can also be **could not start**, **recovered after getting stuck**, **stopped by the budget** or **interrupted**.
:::

### Why an Agent is not working {#agent-status}

The **Dashboard** tab opens with the Agent's card: its name, what it is working on, and one status with the reason in a sentence. It refreshes by itself every few seconds while the page is on screen.

| Status                        | What it means                                                                     | Where it leads       |
| ----------------------------- | --------------------------------------------------------------------------------- | -------------------- |
| **Working**                   | A run is in progress.                                                             | The run              |
| **Idle**                      | Nothing to do. It says when the next run starts, if one is planned.               |                      |
| **Waiting on you**            | One or more decisions wait for your answer.                                       | Your decisions       |
| **Paused by you**             | Somebody pressed **Pause**. The card shows since when, and the note.              |                      |
| **Hit an error**              | Too many runs failed in a row.                                                    | The run that failed  |
| **Stopped by its schedule**   | The heartbeat schedule has no upcoming time.                                      | The Agent's settings |
| **Blocked on a credential**   | A service refused the Agent's account.                                            | Your AI providers    |
| **Its AI key was refused**    | The last run failed, and the AI account the Agent uses is refused or has expired. | Your AI accounts     |
| **Stopped at a spending cap** | The Agent used up its budget, or your account reached its monthly cap.            | The cap              |
| **Stopped by the platform**   | The operator of the platform stopped all Agents.                                  |                      |
| **Not started**               | The Agent has never run.                                                          |                      |
| **Archived**                  | Restore the Agent to use it again.                                                |                      |

A spending cap and a refused AI key stop an Agent although nobody paused it: every run it starts fails at once. The status says so only while it is true. It goes away by itself when the next period of the budget begins, when you raise the cap, or when the key works again. An Agent that you paused keeps saying **Paused by you**.

**Pause** on the card asks for an optional note of up to 200 characters, so that a teammate or you next week can read why. A run in progress finishes, unless you tick **Also stop what is running**; you can also stop it later with **Stop now** on the card. A note that looks like a password or a key is refused.

While an Agent is stopped, Tasks and replies that arrive for it wait. The card lists them, oldest first, each with a link to its Task. **Resume** starts them in that order, up to 50 at a time, and says how many it started. One that can't start yet, for example because its Work has used up its budget, doesn't hold back the others. What a resume leaves behind stays listed on the card and starts by itself: the platform tries again every two hours. A Task that was deleted in the meantime is not started any more.

The cards on the **Agents** tab show the same status, for every Agent of yours on the page, and refresh by themselves too. A draft that never ran reads **Draft**. An Agent that somebody shares with you shows a plain badge such as **Active** or **Paused** instead: the reason belongs to its owner.

### Give an Agent a Task {#assign-task}

**Assign Task** on the card opens a list of your open Tasks. Search it and pick one, or type a title and choose **New Task**. The Agent becomes an assignee of the Task and a run starts on it right away. A new Task goes to the Mission, Idea or Work the Agent belongs to.

When the Agent is paused the Task waits until you resume it. The dialog also says when the run has to wait for another run to end, and when it could not be started: the Task then still belongs to the Agent, and you can run it from its own page.

### What an Agent has been doing {#agent-overview}

Below the health strip, the Agent's owner sees:

- **Recent Tasks**: the five Tasks changed last that the Agent is assigned to, reviews, approves or owns, each with its status.
- **Runs in the last 30 days**: one bar per day, with failed runs in red on top. Point at a bar for the numbers of that day, or open **Show as a table**. Days follow the time zone in your settings.

## Memory

- **Short-term** — the messages within a single run; not persisted.
- **Long-term** — the five definition files, the durable, intentional store the Agent edits deliberately.
- **Passive history** — recent activity, read on demand (not injected every tick, to save cost).
- **Institutional context** — the per-Work [Knowledge Base](./knowledge-base.md): brand voice, legal copy, personas, research, glossary. Agents read from it on every run.
- **Agent memory** — facts, decisions and lessons kept in the [agent-memory](./memory.md#agent-memory) backend (Memanto by default). Relevant memories are recalled into the prompt at the start of each task run, and during a run the Agent can call two tools itself:
    - `memory_search` — look up what earlier runs on this project learned ("how do we deploy staging?"). Results are fenced as untrusted reference data.
    - `memory_save` — keep one durable fact for future runs (a decision and its reason, a working command, an owner preference). Each saved memory is stamped with the Agent and run that wrote it.

    Both tools reach whichever agent-memory provider the owner or Work has enabled; with none enabled they answer with a clear error and the run carries on. Turning the Agent's `memoryRecallEnabled` off removes `memory_search` and the recall block, but keeps `memory_save`: it stops the reading, not the remembering.

- **Facts**: the short facts you save on the [Memory page](./memory.md#facts-in-the-runs-of-your-agents) go with every run, the pinned ones first. With `remember_fact` the Agent proposes a new one, which is used only after you accept it. `memoryRecallEnabled` off means no facts in the run.

Agents cannot read each other's definition files. Shared knowledge flows through **tasks**, **KB documents**, and the **activity log**.

## Tasks, skills, and email

- **Tasks** — Agents create, transition, comment on, and get assigned tasks. Mention an Agent in a task chat (`@ceo can you review this?`) and it replies within seconds. Tasks are the only channel for Agent-to-Agent collaboration, which gives every interaction an audit trail and attributes cost to the Agent that did the work.
- **Skills** — reusable capabilities bound to an Agent or inherited from its scope, surfaced via the Skills tab.
- **Email** — Agents can have their own inbound and outbound mailboxes. See **[Agent Email & Inboxes](./agent-email.md)**.

## Budgets & guardrails

Every Agent can have one budget row, which its owner sets on the **Budgets** tab or with `PUT /api/agents/:id/budget` (a first cap is monthly, in USD). Before any AI call, the platform checks the Agent's remaining headroom for the current interval and short-circuits the run if the cap is hit (logging `AGENT_BUDGET_EXCEEDED`). Repeated failures auto-pause an Agent so a misbehaving worker can't run away with your spend. See [Budgets & Usage](./budgets-and-usage.md).

Three more fuses sit beside the budget:

- **Auto-pause on repeated failures.** The **Pause after failures** field on the Agent's **Settings** tab (default `3`, accepted range 1–20) is how many consecutive failed **heartbeat** runs it takes before the Agent is paused rather than retried again. Task runs (cloud or fleet) do not count toward it; they update the card's last run only.
- **The time limit of a run.** A heartbeat stops after 30 minutes (`AGENT_MAX_RUN_DURATION_SECONDS`) and a Task run after 60 minutes, unless the Agent has a limit of its own: **Settings → Time limit of a run (minutes)**, or `maxRunDurationSeconds` on `PATCH /api/agents/:id`, from one minute to four hours. Leave the field empty to go back to the default. A run that reaches its limit is marked failed with the reason `timeout`, and its receipt names the limit it had. What a Task run had changed by then is [saved on the Task's branch](./task-isolation.md#when-a-run-does-not-end-well), and the Task's thread says so. **Raise the time limit** on that receipt gives the Agent one, two or four hours for its next runs; it runs nothing again, and only the owner of the Agent can press it. The Runs page shows the reason below a failed run, when one is known, and filters by it. A run that is over its limit gets no further attempt after a red quality gate either. A run on one of your own computers keeps the limit of that computer.
- **The doom-loop detector.** Inside a task run's iterate loop, the platform reads the failure trail and stops early when the run is cycling _without progress_ — either the last three attempts produced one identical failure fingerprint, or the trail reached the retry cap with no progress and at least one repeated failure. It never fails a run on its own account: it ends the loop before another attempt is paid for, posts the reason in the task chat ("the run was cycling without progress"), and files an escalation with reason code `loop-detected` carrying the evidence. Defaults: enabled, repeat threshold `3` (`AGENT_RUN_LOOP_REPEAT_THRESHOLD`, clamped 2–10) and retry cap `4` (`AGENT_RUN_LOOP_MAX_RETRIES`, clamped 1–20); set `AGENT_RUN_LOOP_DETECTOR_ENABLED=false` to fall back to the attempt cap alone. Any attempt that reports measurable progress clears both signals.

Which side-effectful actions an Agent may take alone — and which queue for you first — is a separate per-Agent policy with its own `require_approval` / `autonomous` modes, auto-approve and blocked action-type lists. See **[Approvals, Escalations & Guardrail Modes](./approvals-and-escalations.md)**, which is also where `loop-detected` escalations land.

## The Agents workbench

:::note Where to find it
Agents live under **Sidebar → Teams**, which is the hub for your people _and_ your AI workforce: tabs **Teams | Agents | Archived**. The **Agents** tab has its own sub-tabs, **Agents | Skills | Activity**: the catalog below, the Skills catalog (`/agents/skills`) and the runs of all your Agents (`/agents/activity`). The catalog carries the **Agents Chart** button (your Agent hierarchy without human members). `/agents` and `/skills` still work as links: `/skills` redirects to the Skills sub-tab, and `/agents/sessions` redirects to Activity.
:::

- **Sidebar → Teams → Agents tab** lists your Agents as cards, under a **Show** strip: **Mine**, **Shared with me**, **Organization**. Above the cards, type in **Describe the Agent you want**, or pick a template chip. When the list cannot be loaded, the tab says so and offers **Try again** in place of "No Agents yet".
- **Find an Agent.** The bar above the cards narrows them: **All**, **Active** (running ones too), **Paused** or **Error**, one scope, and a search in names and titles. The choices are in the address of the page, so a reload or a shared link keeps them. The tab shows 50 Agents at a time and says how many match; **Load more** adds the next 50. The template row above keeps showing all your Agents. The API takes the same choices: `GET /api/agents?statuses=active,running&scope=work&search=press&limit=50&offset=50`.
- Each **Agent detail page** has these tabs: **Dashboard**, **Activity**, **Terminal**, **Computer** (while the fleet is on, which is the default), **Instructions**, **Skills**, **Capabilities**, **MCP Servers**, **Collaborators**, **Budgets**, **Safety**, **Inbox**, **Settings**. They are listed in full below. Of an Agent a colleague shares with you, you see the **Dashboard** tab only, without the buttons and forms that are for its owner, and a line that says whose it is. An address of another tab shows the same line. `GET /api/agents/:id` tells the two apart with `viewerCanManage`.
- **Pause**, **Resume**, **Activate** and **Restore** are on the Agent's card on the **Dashboard** tab, where a pause can carry a note ([why an Agent is not working](#agent-status)). All lifecycle actions sit on the **Settings** tab: **Run now**, [**Preview prompt**](#preview-prompt), **Pause** / **Resume** (**Activate** for a draft), **Archive** (**Restore** once archived) and **Delete**. **Run now** starts one run whatever the heartbeat cadence, so it is how a manual Agent runs; it is unavailable while the Agent is paused, a draft, archived or already running, and says which. **Pause** also works while a run is going: the run finishes and the Agent stays paused. Resumed before that run ends, the Agent shows as running again, and no second run starts beside it. A heartbeat run can also start from **Run now** on the Agent's row on the **Schedules** page.
- The **Archived** tab starts with 50 archived Agents; **Show more** adds the next 50.
- A Mission's detail page has an **Agents** tab, a Work's header has an **Agents** menu, and an Idea's detail page lists its Agents, so each one shows the Agents that can act on it.

### The tabs {#the-ten-tabs}

| Tab               | Route                       | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dashboard**     | `/agents/:id`               | The Agent's card: its status with the reason, **Pause** / **Resume**, what waits while it is stopped, a button to message the Agent and (with the fleet on) **Watch computer**, heartbeat, idle behavior, last-run and next-heartbeat tiles, a health strip, the [recent Tasks and the runs of the last 30 days](#agent-overview), the capabilities text, the Agent's sessions on your computers, the **Guardrails** card and the Agent's attachments. |
| **Activity**      | `/agents/:id/activity`      | The lifecycle and run-event feed for this one Agent (created, paused, resumed, run triggered, cancelled, budget exceeded, …).                                                                                                                                                                                                                                                                                                                          |
| **Terminal**      | `/agents/:id/terminal`      | A real shell attached to a live run — watch it, or take the keyboard. See [Agent Terminals](./agent-terminals.md).                                                                                                                                                                                                                                                                                                                                     |
| **Computer**      | `/agents/:id/computer`      | Watch the computer this Agent works on, live, and take control when you need to. Shown while the fleet is on, which is the default.                                                                                                                                                                                                                                                                                                                    |
| **Instructions**  | `/agents/:id/instructions`  | The five definition files, in a five-tab markdown editor with autosave.                                                                                                                                                                                                                                                                                                                                                                                |
| **Skills**        | `/agents/:id/skills`        | Skills bound directly to this Agent, plus the ones it inherits from its scope.                                                                                                                                                                                                                                                                                                                                                                         |
| **Capabilities**  | `/agents/:id/capabilities`  | Tool grants, permissions, MCP connections, repositories, Environment and init script. See [Agent Capabilities](./agent-capabilities.md).                                                                                                                                                                                                                                                                                                               |
| **MCP Servers**   | `/agents/:id/mcp-servers`   | Which registered MCP servers this Agent may call — the standalone view of the same state.                                                                                                                                                                                                                                                                                                                                                              |
| **Collaborators** | `/agents/:id/collaborators` | The allow-list that bounds which other Agents this one may delegate to.                                                                                                                                                                                                                                                                                                                                                                                |
| **Budgets**       | `/agents/:id/budgets`       | The spend cap (per calendar month by default) and what has been spent against it in the current period. Set or remove the cap here, or with `PUT /api/agents/:id/budget`.                                                                                                                                                                                                                                                                              |
| **Safety**        | `/agents/:id/safety`        | How far this Agent may go with each kind of work. It starts from the workspace ladder and can only be narrowed here. See [Safety](./settings-map.md#safety).                                                                                                                                                                                                                                                                                           |
| **Inbox**         | `/agents/:id/inbox`         | The Agent's own email: received mail, drafts and the sending policy. See [Agent Email & Inboxes](./agent-email.md).                                                                                                                                                                                                                                                                                                                                    |
| **Settings**      | `/agents/:id/settings`      | Visibility, **Pause** / **Resume** (**Activate** for a draft), **Archive** and **Delete**, name, title, capabilities text, AI provider, Environment, heartbeat cadence, idle behavior, skill context tokens, **Pause after failures**, the permission switches, team and reports-to, repositories, **Merge policy**, and the [Scorecard](./agent-scorecards.md).                                                                                       |

The **Inbox** tab is the Agent's own email, at `/agents/:id/inbox`, with `/agents/:id/inbox/compose` to write a message and `/agents/:id/inbox/:messageId` to read one. It is documented in [Agent Email & Inboxes](./agent-email.md).

### Preview prompt {#preview-prompt}

**Preview prompt** on the **Settings** tab, next to **Run now**, shows what a run would send to the model at that moment, without starting one. Nothing is sent, no run is stored and no budget is used. The panel shows:

- the instructions and the message for the model, built by the same code as a real run, with secrets taken out;
- the size of each part in tokens (an estimate), and what was shortened to fit;
- the Skills that go with the run, and those left out, because the Agent's limit for Skills is full or because it may not use the tools they need;
- the tools the Agent is offered, the provider and the model;
- the estimated cost of the input of the first call. It says **unknown** when no price for the model is known.

Three things join only when a run starts: the memory facts that match it (the pinned ones are in the preview), the tools of connected MCP servers, and the line of the new run itself in its list of recent runs. Changes you have not saved yet are not included, and a run for a Task or a chat gets further text.

`POST /api/agents/:id/dry-run` answers the same as JSON. It takes no body, is limited to 30 calls a minute, and answers `404` for an Agent that is not yours.

:::note The Agent routes
`/api/agents` exposes CRUD, `status`, `heartbeat/pause` and `heartbeat/resume`, `identity`, `held`, `templates` and `from-template/:slug`, `targets`, `guardrails`, `pause`, `resume`, `unarchive`, `files/:name`, `export` / `import`, `run-now`, `dry-run`, `runs` (including `runs/:runId` and `runs/:runId/detail`, plus `cancel`, `steer`, `interrupt`, `resume` on a run), `events`, `skills`, `budget`, `assign-task` and `attachments`.
:::

To rehearse what an Agent does, and not only what it reads: leave its [guardrails](./approvals-and-escalations.md) on `require_approval` so every side-effectful action queues for you, then press **Run now** on its **Settings** tab and read what happened in the **Activity** tab.

### Take an Agent to another workspace {#export-import}

**Export** on the Agent's **Settings** tab saves the Agent as one file: name, title, capabilities text, model, schedule, idle behavior and the five definition files. The file holds no id of your workspace, and an Agent with a text that looks like a password or a key is not exported until you remove it.

**Import Agent** on the **Agents** tab, beside **Create Agent Manually**, reads such a file. It first shows what is in it, then asks where the Agent goes (your whole Workspace, or one Mission, Idea or Work of yours) and what happens when an Agent with this name is already there:

- **Import under a new name** (the default) adds "(imported)" to the name.
- **Import nothing** leaves everything as it is.
- **Replace that Agent** overwrites its name, title, instructions and settings. It keeps its assignments and its budget. A full envelope from the API that names assignments sets them, and the teams of those Missions, Ideas and Works follow.

A new Agent starts as a draft and does nothing until you activate it. Its permissions start switched off, whatever they were before, and the preview lists the ones it had. A spending cap, skills and assignments do not come along.

Over the API, `GET /api/agents/:id/export` returns the full envelope and `?portable=true` the file without ids; `POST /api/agents/import` accepts both.

## Creating an Agent

1. Sidebar → **Teams** → **Agents** tab → **Create Agent Manually** (or describe the Agent you want in the box above it).
2. Pick a template, or **Start from scratch**.
3. Pick a scope: your whole Workspace (Tenant) for a company-wide role, or one Mission, Idea or Work.
4. Give it a name and an optional title, then **Create Agent**. It starts in `draft`.
5. On the **Settings** tab, describe its capabilities, pick a provider and model (or keep the workspace default), optionally set a heartbeat cadence, then click **Activate**.

You can also drive everything from the **platform chat** — _"Create a CEO agent for my company mission and run it daily."_ The chat's generated tool registry covers the Agent surface directly, with these tools and no others:

- **Catalog and lifecycle** — `list_agents`, `get_agent`, `create_agent`, `update_agent`, `delete_agent`, `pause_agent`, `resume_agent`.
- **Templates** — `list_agent_templates`, `create_agent_from_template`.
- **Runs** — `run_agent_now`, `list_agent_runs`, `cancel_agent_run`.
- **Skills, budget and work** — `get_agent_skills`, `get_agent_budget`, `assign_task_to_agent`.
- **Definition files** — `get_agent_file` and `update_agent_file`, the chat-side pair for `GET` / `PUT /api/agents/:id/files/:name`. The same five files are edited by hand in the **Instructions** tab.
- **Portability** — `export_agent` and `import_agent`, for `GET /api/agents/:id/export` and `POST /api/agents/import`.
- **Attachments** — `list_agent_attachments`, `add_agent_attachment`, `remove_agent_attachment`.

:::info What the chat cannot do for an Agent
A few Agent routes have **no chat tool** and are reachable only from the dashboard tabs above or the REST API: `targets` (assign an Agent to a Mission/Idea/Work), `guardrails`, `unarchive`, `events`, `dry-run`, the single-run detail reads, and the mid-run `steer` / `interrupt` / `resume` controls. Call [`/api/agents`](../api/agents.md) directly for those.
:::

:::note What the MCP server can do with Agents
The [Ever Works MCP server](./mcp-server.md) has nine Agent tools: `list_agents`, `get_agent`, `list_agent_runs`, `get_agent_run`, `run_agent_now`, `cancel_agent_run`, `pause_agent`, `resume_agent` and `get_agent_budget`. An external MCP client can read Agents and their runs, start or cancel a run, and pause or resume an Agent. It cannot create, edit or delete one. Use the [platform chat](./platform-chat.md), the dashboard, or the REST API for that.
:::

### Ready-made Agents {#ready-made-agents}

**Agents → Templates** (`/agents/templates`) opens with Agents that need no setup: Content Marketer, SEO Auditor, Lead Researcher, Outreach Drafter, Social Scheduler, Competitive Analyst and Ada, who hands work to the right part of the team, and the six the ready-made [Task workflow](./task-templates.md) is written for: Spec Writer, Planner, Reviewer, Implementer, Senior Developer and Librarian. The Implementer and the Senior Developer may commit and open pull requests, the others only write and review. Each card says what the Agent does. **Create** makes your own copy and opens it: a draft for your whole Workspace, with its instructions written and set to ask for your approval before it acts. Change what you like, then activate it. If its instructions or its limits cannot be saved, nothing is created, and the card says so.

You can have one Agent of a name. If you already have a Content Marketer, rename it before you create another one. An archived Agent and one in another workspace count too.

The templates of the repository are listed below them, under **More templates**.

## See also

- [Missions](./missions.md) · [Ideas](./ideas.md) · [Creating a Work](./creating-a-work.md)
- [Approvals, Escalations & Guardrail Modes](./approvals-and-escalations.md) — the guardrail modes, the approval queue, and where `loop-detected` escalations arrive
- [Agent Capabilities](./agent-capabilities.md) — the Capabilities tab: tool grants, MCP connections, repositories, Environment, init script
- [Agent Terminals](./agent-terminals.md) — the Terminal tab: attach a live shell to a run
- [Agent Scorecards](./agent-scorecards.md) — quantified targets on the Settings tab, so an Agent's output is measurable
- [Agent Email & Inboxes](./agent-email.md)
- [Knowledge Base](./knowledge-base.md)
- [Autonomous Operation](./autonomous-operation.md)
- [Budgets & Usage](./budgets-and-usage.md)
- [Platform Chat](./platform-chat.md) · [MCP Server](./mcp-server.md)
- API reference: [Agents](../api/agents.md), [Tasks](../api/tasks.md), [Skills](../api/skills.md)
