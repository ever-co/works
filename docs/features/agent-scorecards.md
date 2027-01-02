---
id: agent-scorecards
title: Agent Scorecards
sidebar_label: Agent Scorecards
description: Quantified goals on an Agent — target, current, floor and stretch per metric — so an AI worker's output is measurable.
---

# Agent Scorecards

A **scorecard** is the set of numbers one [Agent](./agents.md) is judged on: "5 pull requests merged a week", "12 posts published a month", "keep the backlog under 20". Each metric carries a **target**, the **current** value, and optional **floor** and **stretch** bounds, and the platform colors it — _Exceeded_, _On track_, _Behind_, _Critical_ — from those numbers alone.

It is the answer to "is this AI employee actually delivering?" in a form you can read in two seconds, attached to the Agent itself rather than to a report you have to assemble.

:::info Two kinds of numbers

- **By hand** (the default): you, or a script calling the API, type `current`. Nothing changes it on its own.
- **Counted automatically**: the platform counts completed runs, done Tasks or merged pull requests of this Agent for the current period. See [Let the platform count](#let-the-platform-count).

One thing does **not** exist yet: an org-wide roll-up. No "agents at risk" tile aggregates scorecards across your workspace. The aggregation helper exists in the codebase (`summarizeScorecard()` in `packages/agent/src/agents/scorecard.ts`, which counts metrics per status), but nothing renders it.
:::

:::note Where to find it
**Sidebar → Teams → Agents** tab → open any Agent → **Settings** (`/agents/:id/settings`) → the **Scorecard** card, below **Merge policy**.

A brand-new Agent has no scorecard, and the card says so: _"No metrics yet. Add quantified goals so this Agent's output is measurable."_
:::

## Anatomy of a metric

A scorecard is an ordered array of up to **12** metrics stored on the Agent. Each one:

| Field           | Required | Rules                                                                                      |
| --------------- | -------- | ------------------------------------------------------------------------------------------ |
| **key**         | yes      | Kebab-case (`prs-merged`, `nps`, `weekly-revenue-usd`), ≤ 64 chars, unique in the array.   |
| **label**       | yes      | What a human reads — 1 to 80 characters. Shown on the card.                                |
| **target**      | yes      | The goal value for the period. Any finite number, including `0` and negatives.             |
| **current**     | yes      | The latest measured value. Typed by you, or counted (then you may leave it out).           |
| **floor**       | no       | Minimum acceptable value. Below it, the metric reads **Critical**.                         |
| **stretch**     | no       | Ambition line. At or above it, the metric reads **Exceeded**.                              |
| **unit**        | no       | Display-only suffix — `PRs`, `%`, `usd`. ≤ 20 characters. Set through the API (see below). |
| **period**      | yes      | `weekly`, `monthly`, or `quarterly` — how often you intend to meet or reset the target.    |
| **countedFrom** | no       | `runs-completed`, `tasks-done` or `prs-merged`. Missing or `null` = by hand.               |

For a number typed by hand the `period` is documentation, not a scheduler: nothing resets `current` when a week rolls over. It tells whoever reads the card what "5" means. A counted number starts at 0 with each new period.

`key` is the stable handle — it survives label edits, and it is what future automation will match on. When you add a row in the UI you never type it: the key is derived by kebab-casing your label (and de-duplicated with a numeric suffix if that collides). Rows that already exist keep the key they were stored with.

## Let the platform count

Pick a source under **Counted from** in the editor, and the number looks after itself: "10 pull requests merged a month" shows 9 after the ninth merge, without anyone typing it.

| Counted from             | What is counted in the current period                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| **Runs completed**       | Runs of this Agent that ended successfully. Failed and stopped runs do not count.                                                 |
| **Tasks done**           | Tasks this Agent is assigned to that were moved to Done and still are. A Task without an assigned Agent counts for its own Agent. |
| **Pull requests merged** | Pull requests of the same Tasks, from the moment the platform saw them merged (it looks every few minutes).                       |

- The number is counted each time the Agent is read. A week begins on Monday, a quarter in January, April, July and October, all at midnight in the time zone of the person who reads: the one from their settings, else the one of their browser, else UTC.
- You cannot type a counted number. Set **Counted from** back to **By hand** to type it again. The field then starts with the last count.
- If a count cannot be read, the card says **Not available** instead of 0, and gives the metric no status.
- Metrics saved before this existed stay **By hand**.
- A Task that spans several repositories counts with its main pull request.

## How a metric is scored

Status is derived on every render from the four numbers — nothing is stored:

```mermaid
flowchart TD
    A[metric] --> B{floor set and<br/>current below it?}
    B -- yes --> C[Critical]
    B -- no --> D{stretch set and<br/>current at or above it?}
    D -- yes --> E[Exceeded]
    D -- no --> F{current at or<br/>above target?}
    F -- yes --> G[On track]
    F -- no --> H[Behind]
```

| Status       | Meaning                                             | On the card                |
| ------------ | --------------------------------------------------- | -------------------------- |
| **Critical** | A `floor` is set and `current` is below it.         | Red badge, red bar.        |
| **Exceeded** | A `stretch` is set and `current` is at or above it. | Green badge, green bar.    |
| **On track** | `current` is at or above `target`.                  | Neutral badge, accent bar. |
| **Behind**   | Below target, but not under the floor.              | Amber badge, amber bar.    |

The **floor check runs first**, so an under-floor metric reads _Critical_ regardless of the other bounds. Floor and stretch are both optional — a metric with neither only ever reads _On track_ or _Behind_.

The progress bar is `current / target`, clamped to 0–100%. For a target of `0` or less the ratio is meaningless, so the bar fills only once `current` is **strictly** above the target — a `target: 0, current: 0` metric reads as "not started" rather than "done".

Under each metric the card prints the raw numbers: `3 / 5 PRs · Weekly`.

## How to add metrics to an Agent

1. Open **Sidebar → Teams → Agents**, click the Agent, and go to its **Settings** tab (`/agents/:id/settings`).
2. Scroll to the **Scorecard** card and press **Edit**.
3. Press **Add metric**. A row appears with **Metric**, **Period**, **Target**, **Current**, **Floor** and **Stretch** fields. The button disables once the scorecard holds 12 rows.
4. Type the metric name into **Metric** (this also seeds the stored key), pick the **Period**, and under **Counted from** say whether you type the number or the platform counts it.
5. Fill **Target** and, for a number you type, **Current**. Leave **Floor** and **Stretch** blank unless you want the red and green bands.
6. Repeat for each metric. Use the **✕** button on a row to drop it.
7. Press **Save scorecard**. A _Scorecard saved_ toast confirms the write, and the card re-renders with badges and bars.

**Cancel** discards the whole editing session — including rows you added and rows you removed — and restores what is stored.

Two client-side checks fire before the request leaves the browser:

| Toast                                | Cause                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| _Every metric needs a label_         | A row's **Metric** field is empty or whitespace.                                                                             |
| _Targets and values must be numbers_ | **Target**, or a **Current** you type, is blank or not a finite number, or a filled **Floor** / **Stretch** is not a number. |

Deleting every row and saving clears the scorecard back to "none configured" — the card returns to its empty state.

:::tip Editing a metric is the whole scorecard
**Save scorecard** writes the entire array, not the row you touched. If two people edit the same Agent's scorecard at once, the last save wins outright. For anything you script, read the current array first, change what you need, and send the whole thing back.
:::

## Setting a scorecard over the API

Scorecards are written through the Agent's normal update endpoint.

| Method  | Endpoint          | Notes                                                                            |
| ------- | ----------------- | -------------------------------------------------------------------------------- |
| `PATCH` | `/api/agents/:id` | The only way to write a scorecard. Whole-array replace.                          |
| `GET`   | `/api/agents/:id` | Returns `scorecard`, counted metrics filled in — `null` when none is configured. |
| `GET`   | `/api/agents`     | The index list carries `scorecard` on every Agent it returns.                    |

```bash
curl -X PATCH http://localhost:3100/api/agents/<agent-id> \
  -H "Authorization: Bearer <session-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "scorecard": [
      {
        "key": "prs-merged",
        "label": "Pull requests merged",
        "target": 5,
        "current": 3,
        "floor": 2,
        "stretch": 10,
        "unit": "PRs",
        "period": "weekly"
      },
      {
        "key": "posts-published",
        "label": "Blog posts published",
        "target": 12,
        "current": 12,
        "period": "monthly"
      }
    ]
  }'
```

This is also how you set a **unit** — the card has no unit editor in this increment, but a unit written through the API is preserved by every subsequent UI save and shown next to the numbers.

:::warning You cannot create an Agent with a scorecard in one call
`POST /api/agents` **rejects** an inline `scorecard` with `400` — the create body has no such property, and the API refuses unknown properties rather than silently dropping them. Create the Agent first, then `PATCH` the scorecard onto it. A fresh Agent always starts at `scorecard: null`.
:::

To have a metric counted, send `countedFrom` and leave `current` out:

```json
{ "key": "prs-merged", "label": "Pull requests merged", "target": 10, "period": "monthly", "countedFrom": "prs-merged" }
```

All three endpoints answer the counted number in `current`, and `null` there when it could not be counted. You can send what you read straight back: `current` is ignored for a counted metric. For an account without a time zone, add `?browserTz=Europe/Paris` to say where the period begins.

### Replace and clear semantics

| You send                  | Result                                                                    |
| ------------------------- | ------------------------------------------------------------------------- |
| A new array               | Replaces the stored array outright — there is **no** per-key merge.       |
| `[]` (empty array)        | Clears the scorecard; the stored value normalizes to `null`.              |
| `null`                    | Clears the scorecard.                                                     |
| No `scorecard` key at all | Leaves an existing scorecard untouched (patch other Agent fields freely). |

Storage is faithful in both directions: unset optional fields stay **omitted** rather than being coerced to `null`, an explicit `null` for `floor` / `stretch` / `unit` round-trips as `null`, array order is preserved, and negative, zero and decimal values survive unchanged. A scorecard write bumps the Agent's `updatedAt`.

### Validation

Every write is checked twice — once by the HTTP layer (per-metric messages naming the offending index) and once inside the service, so non-HTTP callers such as tools and imports get the same rules. Both reject with `400`.

| Rule                                            | Violation returns                                       |
| ----------------------------------------------- | ------------------------------------------------------- |
| `key` matches `^[a-z0-9]+(?:-[a-z0-9]+)*$`      | `400` — the key must be kebab-case.                     |
| `key` ≤ 64 chars, unique within the array       | `400` — over-long, or duplicated keys.                  |
| `label` 1–80 chars                              | `400` — empty, missing, or over-long label.             |
| `target` / `current` finite numbers             | `400` — strings, `NaN` and `Infinity` are all rejected. |
| `countedFrom` one of the three sources, or null | `400` — any other value.                                |
| `floor` / `stretch` finite numbers when present | `400` — a non-number bound.                             |
| `unit` ≤ 20 chars                               | `400` — over-long unit.                                 |
| `period` in `weekly`/`monthly`/`quarterly`      | `400` — any other value.                                |
| At most 12 metrics                              | `400` — 12 is accepted, 13 is not.                      |
| No unknown properties on a metric               | `400` — a typo'd field is rejected, not ignored.        |
| `scorecard` is an array (or `null`)             | `400` — an object or string is rejected.                |

A rejected write changes nothing: the previously stored scorecard is left exactly as it was.

Access follows the same rules as the rest of the Agent API — an unauthenticated `PATCH` is `401`; another user's Agent is `404` on both read and write (never `403`, so nothing leaks about whether the id exists); an unknown-but-valid UUID is `404`; a malformed UUID is `400`.

## Scorecards, Goals, and budgets

Three different things measure an Ever Works workspace. They do not overlap:

| Surface                              | Where the number comes from                    | What it does about it                                                           |
| ------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| **Agent scorecard**                  | You type it, or the platform counts it.        | Colors the metric. Records intent. Changes nothing else.                        |
| **[Goal](./goals.md)**               | A metrics provider plugin, read on a schedule. | Records a sample per evaluation, tracks progress and lifecycle toward a target. |
| **[Budget](./budgets-and-usage.md)** | Actual AI spend, computed per call.            | **Enforced** — blocks or alerts on the next call once the cap is hit.           |

Read it as: a **Goal** is a measured number with history and a scheduler; a **scorecard** is a stated or counted number attached to a worker; a **budget** is a hard limit with teeth. If you want a number from elsewhere, or its history, create a Goal. If you want an Agent stopped when it overspends, set a [budget](./budgets-and-usage.md) on the Agent's **Budgets** tab.

A scorecard is deliberately inert: no status — not even _Critical_ — pauses an Agent, blocks a run, skips a heartbeat, or raises a notification.

## What a scorecard does not do

| Not yet                                     | What that means for you                                                                                                           |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Other sources than the three above          | Update the number yourself, from the UI or with a scripted `PATCH` (a nightly job against `/api/agents/:id` works well today).    |
| Org-level roll-up of scorecards             | Review scorecards Agent by Agent on each **Settings** tab; there is no cross-Agent summary screen.                                |
| History or samples                          | Saving a new `current` overwrites the old one. Nothing keeps the previous value — use a [Goal](./goals.md) when you need a trend. |
| A unit editor in the card                   | Set `unit` through the API; the UI preserves it.                                                                                  |
| Scorecards in the per-Agent export envelope | Exporting and re-importing an Agent does not carry its scorecard — re-apply it with a `PATCH` after the import.                   |

## Suggested starting scorecards

Concrete metrics beat abstract ones. A few that map cleanly onto what Agents actually produce in Ever Works:

| Agent                                                    | Metric                  | Target | Floor | Stretch | Period  |
| -------------------------------------------------------- | ----------------------- | ------ | ----- | ------- | ------- |
| Reviewer ([community PRs](./community-pr-processing.md)) | Pull requests reviewed  | 20     | 8     | 40      | weekly  |
| Editor ([blog Work](./creating-a-work.md))               | Posts published         | 12     | 6     | 20      | monthly |
| Researcher ([Mission](./missions.md))                    | Ideas accepted          | 4      | 1     | 8       | monthly |
| Maintainer ([quality gates](./quality-gates.md))         | Required checks passing | 6      | 5     | —       | weekly  |

Note the shape of that last row. Scorecard status is higher-is-better only: a `floor` fires _Critical_ when `current` drops **below** it, so it cannot flag a lower-is-better metric like open failures — a `target: 0, floor: 0` metric reads _On track_ the moment a failure appears, not _Critical_. Restate the metric so that more is better, as above (target = the number of required checks, floor = the count below which the Agent is blocking a release), or track the failure count as a [Goal](./goals.md), which keeps history.

## Related

- [Agents (Your AI Employees)](./agents.md) — the Agent concept, scopes, definition files and heartbeats.
- [Agent Capabilities](./agent-capabilities.md) — what the Agent being measured is actually allowed to do.
- [Goals](./goals.md) — measured metrics with a provider, a schedule, and history.
- [Budgets & Usage](./budgets-and-usage.md) — the enforced spend limits, including the Agent's **Budgets** tab.
- [Teams](./teams.md) — org chart, reporting lines, and the Agents tab the scorecard hangs off.
- [Activity](./activity.md) — what an Agent actually did, run by run.
- [Settings Map](./settings-map.md) — every settings surface in the dashboard, including the Agent tabs.
