---
id: agent-commands
title: CLI Agent Commands
sidebar_label: Agent Commands
sidebar_position: 6
description: See what your Agents do, start one, follow its run, tell it something, stop, pause and resume it from your terminal with works agent.
---

# CLI Agent Commands

`works agent` shows your [Agents](../features/agents.md) and keeps them going from the terminal.

```bash
works agent list
works agent run Builder --wait
works agent steer Builder "Use the staging key"
works agent pause Builder --note "wrong branch"
```

| Command                            | What it does                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| `works agent list`                 | Lists your Agents, what each one does right now, why one does not work, and how its last run ended |
| `works agent show <agent>`         | Prints one Agent: its state, schedule, budget and the runs that go on                              |
| `works agent runs <agent>`         | Lists its runs, the newest first, with what each one came to                                       |
| `works agent run <agent>`          | Starts it now, whatever its schedule says; `--wait` follows the run until it ends                  |
| `works agent follow <agent> [run]` | Prints what a run does until it ends                                                               |
| `works agent steer <agent> <text>` | Tells it something while it works                                                                  |
| `works agent stop <agent> [run]`   | Stops a run now; the Agent itself stays on                                                         |
| `works agent pause <agent>`        | Lets it take no new work until you resume it                                                       |
| `works agent resume <agent>`       | Lets it work again and starts what was held back                                                   |
| `works agent budget <agent>`       | Prints what it spent and what it may spend                                                         |

`<agent>` is the name, in any case and in quotes when it has a space, or the id. When two Agents have the same name, the command stops and prints their ids. The commands look in the [organization you work in](./commands.md#organizations-org).

Every command takes `--json` and works in a script. The exit codes are the ones of every script command: `0` done, `1` failed or refused, `2` something missing or wrong on the command line, `124` waited too long.

## See why an Agent does not work

`works agent list` prints the reason in its own column: paused with the note you wrote, stopped after a number of failures, stopped at its budget, or waiting for a connection. `--status <status>`, `--work <work>`, `--search <text>`, `--limit <n>` and `--offset <n>` narrow the list.

## Start one and follow it

`works agent run Builder` answers as soon as the run is started. With `--wait` it prints what the Agent writes and does until the run ends. `works agent follow Builder` does the same for a run that somebody else or a schedule started. Ctrl+C stops the watching, never the run.

The exit code of `--wait` and `follow` is `0` only when the run did its work, and `1` when it failed, was stopped or stopped with a question. `--timeout <minutes>` gives up watching after that time with exit code `124`.

A paused Agent does not start. The command prints the reason of the platform and the `works agent resume` command that helps.

## Stop, pause and resume

`stop`, `steer` and `follow` take the run that goes on. When several go on, name one: `works agent stop Builder <run>`, or `--run <id>` for `steer`.

`works agent pause` lets a run at work finish. `--stop-runs` asks those runs to stop as well. `--note <text>` says why, for everybody who sees the Agent. Never put a key or a password there: the platform refuses a note that looks like one.
