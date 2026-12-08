---
id: public-stats
title: Public statistics API
sidebar_label: Public statistics
description: One unauthenticated, read-only route with live counts of Agents and runs for a public status page to poll — off by default, counts only.
---

# Public statistics API

One route, with no authentication, for a public status page to poll every few seconds:

| Method | Path                | Description                                                         |
| ------ | ------------------- | ------------------------------------------------------------------- |
| GET    | `/api/public/stats` | Live counts of Agents and runs, for the whole installation and ours |

It answers how many Agents exist and are running, and how many runs are running, have started and have finished.

It is **off by default**. Unless the operator sets `EVER_PUBLIC_STATS_ENABLED=true`, the module is not loaded and the
route answers `404`, so a self-hosted installation exposes nothing. The platform pushes nothing anywhere: whoever wants
the numbers asks for them.

It is separate from [Anonymous usage statistics](../ever-platform/anonymous-statistics.md), which sends a daily report
to Ever Platform.

## Response

```json
{
	"computedAt": "2026-12-08T10:30:00.000Z",
	"all": { "agents": 1234, "agentsRunning": 5, "runsRunning": 7, "runsStarted": 98765, "runsFinished": 98700 },
	"own": { "agents": 12, "agentsRunning": 2, "runsRunning": 2, "runsStarted": 4321, "runsFinished": 4300 }
}
```

Counts only: every number is a non-negative integer, and the response never holds an id, a name, an Organization, a
tenant, a figure for one Organization, or any text.

| Field           | Meaning                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `computedAt`    | When the running counts (`agentsRunning`, `runsRunning`) were read                                       |
| `all`           | The whole installation: every Organization and every personal account                                    |
| `own`           | The Organizations listed in `EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS` only. Absent when the list is empty |
| `agents`        | Agents that exist: every Agent that is not archived                                                      |
| `agentsRunning` | Distinct Agents with at least one run that is running right now                                          |
| `runsRunning`   | Runs whose status is `running` right now. Queued runs are not counted                                    |
| `runsStarted`   | Runs that have ever started (the run has a start time)                                                   |
| `runsFinished`  | Runs that started and have ended: `completed`, `failed` or `cancelled`                                   |

`runsStarted` and `runsFinished` are read in one query, so they always agree with each other. A run that was cancelled,
or whose dispatch failed, before it started is in neither. `runsStarted - runsFinished` is the number of runs that
started and have not ended: the running runs, plus any run that started and was then put back in the queue to wait (a
run on a computer whose model quota ran out).

Both totals only grow, with one exception: they fall when run records are deleted (an Agent or an account is deleted, or
the optional `AGENT_RUN_RETENTION_DAYS` cleanup removes old runs). A caller that turns the differences between two polls
into "a run started" and "a run finished" events should ignore a decrease.

## Freshness and cost

The numbers are kept in the memory of each API process, so the database load does not depend on how often the route is
called:

- `agentsRunning` and `runsRunning` are read at most once every 2 seconds.
- `agents`, `runsStarted` and `runsFinished` are read at most once every 60 seconds.
- Requests that arrive while a read is in progress share that read.
- A good answer carries `Cache-Control: public, max-age=2`.

Each API replica keeps its own copy. With more than one replica, two consecutive polls can be answered by different
replicas, whose totals can differ by up to a minute; a caller should keep the highest total it has seen.

The route is under the same rate limiter as every other route.

## Errors

| Status | When                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------- |
| `404`  | Public statistics are switched off (the default)                                                        |
| `429`  | Too many requests                                                                                       |
| `503`  | The database could not be read and no earlier numbers exist. The body is a plain message with no detail |

When a read fails and earlier numbers exist, the route answers `200` with those numbers and the `computedAt` they were
read at. The database is then asked again at most once every 2 seconds.

## Configuration

| Variable                                 | Description                                                                                                                        | Default |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `EVER_PUBLIC_STATS_ENABLED`              | `true` switches the route on; unset, empty, `false` or any other value keeps it off (`404`)                                        | off     |
| `EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS` | Comma-separated Organization ids (UUIDs) counted under `own`, at most 50. Empty: no `own` key. An id that is not a UUID is ignored | --      |

Both are read once, when the API starts. See [Environment variables](../environment-variables.md#public-statistics).
