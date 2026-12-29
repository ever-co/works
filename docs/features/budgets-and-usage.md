---
id: budgets-and-usage
title: Budgets & Usage
sidebar_label: Budgets & Usage
---

# Budgets & Usage

Every AI call the platform makes — generating a Work, refreshing Ideas, running a Mission tick, building from an Idea — costs money. **Budgets** let you cap that spend at these scopes: per-Work, per-Mission, per-Idea, per-Agent and account-wide.

Hit a cap and the next AI call is **blocked** (or **alerted**, depending on configuration) before it runs, not after the bill arrives.

## What gets counted

Each AI call records a usage row tagged with:

- The **plugin** that ran (`openai`, `anthropic`, `tavily`, etc.)
- The **owner** — what the cost should bill against
- The token / request counts the plugin reported back
- A cents-denominated cost computed from the plugin's price list

Owner types:

| Owner type  | When it's used                                                             |
| ----------- | -------------------------------------------------------------------------- |
| **work**    | Calls made during a Work's generation pipeline.                            |
| **mission** | Calls made by a Mission tick (Idea research) or by a Mission's auto-build. |
| **idea**    | Calls made while building a specific Idea into a Work.                     |
| **agent**   | Calls made by an Agent's runs.                                             |

The same call can roll up at multiple scopes — a Mission-auto-build call counts against the **Idea** budget AND the **Mission** budget AND your **account-wide** total.

## Account-wide caps

The **Month Spend** tile on the dashboard shows your current calendar-month total + the global cap (if set). Click through to the full usage breakdown under Settings.

| Cap setting                  | What it does                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accountWideMonthlyCapCents` | Monthly cap in cents. Empty means no account-wide cap.                                                                                             |
| `accountWideAllowOverage`    | When true (the default), the cap is advisory: you are alerted and work continues. When false, new AI calls are refused once spend reaches the cap. |

Set under **Settings → Work Agent → Account-wide budgets** (**Set a monthly cap**, **Monthly spend cap (USD)**, **Allow overage past the cap (with warning)**). You get one notification a month at 80% and one at 100%, and new ones when you change the cap and reach it again; there is no separate alert-threshold setting for the account-wide cap.

With overage switched off, reaching the cap stops:

- every AI call, with or without a Work: chat, Ideas, Missions, item tools. The chat names the cap and links to the setting;
- searches, screenshots, page extractions and metrics from a provider that charges per call. Providers that charge nothing keep answering;
- Agent runs in the cloud, also for Agents without a budget of their own. The run says why it stopped, and what a running Agent already wrote stays;
- new generations of a Work. A scheduled update skips its slot, without counting as a failure.

Everything starts again on the first day of the next month (UTC), or as soon as you raise the cap or allow overage; a scheduled Agent notices at its next try, at most about an hour later. Work on your own computers, and generations already handed to the background worker, go on. So do voice transcription and search indexing, which the spend does not count today. The total is the one on the **Month Spend** tile, which counts work on your own computers at list price.

## Per-Mission caps

Each Mission can carry its own guardrails (separate from the account-wide cap). Set `requireApprovalBeforeCreate` and `maxBudgetCentsPerRun` in the [**Guardrails** box](./missions.md#guardrails) of the Mission's page; those are the two its runs follow today. The others are stored when a [Mission Template's manifest](./mission-templates.md#the-worksmissionyml-manifest) or the API sets them, and have no effect on a Mission's runs yet.

| Guardrail                         | What it caps                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `maxWorksPerRun`                  | How many Works a single Mission tick can spawn / queue.                          |
| `maxItemsPerWork`                 | How many items each spawned Work's generation can produce.                       |
| `maxBudgetCentsPerRun`            | Hard spend cap for each run of the Mission's Tasks, see below.                   |
| `requireApprovalBeforeCreate`     | New Tasks wait in **Backlog** until you move them to **To do**.                  |
| `requireApprovalBeforeDelete`     | Same, for destructive ops.                                                       |
| `requireApprovalAboveBudgetCents` | Approval kicks in only when the spend forecast crosses this threshold.           |
| `dryRunByDefault`                 | Run the Mission tick without making real AI calls — useful for testing the loop. |

These are **additive** — the strictest among Mission / account-wide / per-Work guardrails wins.

### The cap for one run

Set it on the Mission page under **Guardrails → Edit guardrails → Max budget per run**; a Mission Template can bring one too. It applies to every run of the Mission's Tasks that starts afterwards, in the cloud and on your own computers. A run keeps the cap it started with, also when it is resumed.

In the cloud, a run compares what it has spent with its cap before each AI call, and again before a new attempt at the acceptance checks. A call that is already running finishes, so the total can end slightly above the cap. When the cap is reached:

- the run stops and says **Stopped at the cap of $5.00 for one run** on the Task and in your Inbox;
- the changes made so far are saved on the Task's branch, without opening a pull request. They are not added to a pull request that is already open when the merge policy lets agents merge it;
- resuming the run, on the Task or by answering in the Inbox, starts the next one with the same cap.

A run without a cap never stops for this reason, and neither does a run whose spend cannot be read at that moment.

## Per-Idea + per-Work budgets

The Mission detail page surfaces a **Budget** card showing current-period spend, the cap that applies, and the percentage used. The same card appears on the Idea detail and Work detail pages with the same shape (the underlying API returns identical envelopes regardless of owner type).

The card shows:

- **Current spend** — cents spent this billing period for this owner.
- **Cap** — the most restrictive cap that applies (per-owner if set, else account-wide).
- **% used** — current ÷ cap, or `null` if no cap.
- **Blocked** — true when the next call would refuse.

If the cap is `null` (no cap set), no percentage is shown and the card just renders the current spend.

### When a Work reaches its cap

A Work can have a monthly cap of its own, and one for a single plugin, under **Settings → Budgets & Usage** of the Work. Without overage, a call over the cap is refused. A chat that uses the Work then names the Work, the cap and the day it starts again (the first of the next month, UTC), and its owner and managers get **Raise the cap**. Someone who may not see what the Work spends reads only that a spending cap was reached. An Agent of the Work that could not reply for this reason says so under your message.

Programs that call the chat endpoint get a `402` with `error.code` `work_budget_exceeded`; the account's own cap keeps `account_budget_exceeded`.

## Billing modes

A scheduled Work's runs can be billed in one of two modes:

- **Subscription** (`subscription`, the default): your plan covers the runs.
- **Pay-per-use** (`usage`): each run is billed on its own.

Pick at the Work-Schedule level. Mission auto-builds always run in USAGE mode (per-Work pro-rata doesn't fit the spawn-on-demand pattern).

## What happens when a cap is hit

Order of precedence on each call:

1. **The run's own cap** (Mission `maxBudgetCentsPerRun`) — if set, the run stops before its next AI call.
2. **Account-wide cap** — checked next. Refuses if `accountWideAllowOverage=false`; at 80% and at 100% it alerts either way.
3. **Per-Work budget** — checked at generation-step granularity.

A refusal:

- Marks the parent operation as `blocked` (Mission tick → `status: blocked`; Idea build → `status: failed`).
- Writes no usage row: the refused call never reaches the plugin.
- Triggers the budget-alert handler: in-app notification, email and analytics event for a Work's budget, an in-app notification for the account-wide cap.

An Agent's own cap refuses its run before any AI call. The Agent keeps its schedule and its failure count, and while the cap holds, its scheduled heartbeats are tried at most once an hour: an Agent that runs every five minutes makes one refused run an hour, not twelve, and an hourly or slower Agent keeps its own slots. It never waits past the first slot of the next budget period, and saving its cap on the Agent's **Budgets** tab puts it back on its next slot.

An alert without refusal (overage allowed):

- Each threshold alerts once per budget period, and again after you raise the cap. The notifications about the old cap then go away.
- The call proceeds and the actual spend lands on the usage row.

## Where the numbers come from

Each plugin reports the cost of a call in cents when it records its usage. The platform then sorts the row by who paid: a call paid with a credential your Workspace owns is recorded and never charged, and a call the platform pays for is priced in credits from the platform's price list. A call that reports no cost records a zero-cost row, so the operation still has an audit trail.

Model work an Agent does on **your own computers** (Claude Code and Codex on a Fleet node, paid by the machine's own sign-in) is counted from the computer's opt-in usage scan and priced at **list price** — see [Usage and cost on your Fleet](./fleet-usage.md). It counts toward the Agent's Budget as a non-debiting row; no credit is ever debited for it.

## API

| Verb               | Endpoint                                 |
| ------------------ | ---------------------------------------- |
| Account-wide usage | `GET /api/me/usage/account-wide`         |
| Per-Mission budget | `GET /api/me/missions/:id/budget`        |
| Per-Mission months | `GET /api/me/missions/:id/spend-history` |
| Per-Idea budget    | `GET /api/me/work-proposals/:id/budget`  |
| Per-Agent budget   | `GET` and `PUT /api/agents/:id/budget`   |
| Per-Work budgets   | `GET /api/works/:workId/budgets`         |
| Per-Work usage     | `GET /api/works/:workId/usage/summary`   |

Same routes are exposed as MCP tools (`get_account_usage`, `get_mission_budget`, `get_idea_budget`, and `get_agent_budget` for the Agent read; a Mission's months and setting an Agent's cap have no tool) — see the [MCP Server](./mcp-server.md) docs.

## Where to go next

- [Missions](./missions.md) — where Mission-level guardrails are set.
- [Mission Templates](./mission-templates.md) — how a template's manifest seeds the spawned Mission's guardrails.
- [Scheduled Updates](./scheduled-updates.md) — billing-mode choices for Work schedules.
