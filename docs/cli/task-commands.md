---
id: task-commands
title: CLI Task Commands
sidebar_label: Task Commands
sidebar_position: 5
description: Write a Task, start its Agent, follow the run and read what came of it from your terminal with works task.
---

# CLI Task Commands

`works task` works with your [Tasks](../features/tasks.md) from the terminal: write one, start its Agent, follow the run, read the change, move it on.

```bash
works task create --title "The login redirect goes to /home" --work my-site --agent Builder
works task run T-12 --wait
works task diff T-12
works task move T-12 done
```

| Command                            | What it does                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `works task list`                  | Lists Tasks, the last changed first, with the state of their last run and pull request                         |
| `works task show <task>`           | Prints one Task: details, sub-tasks, pull request, last run and cost; `--messages` adds what was written on it |
| `works task create`                | Writes a Task                                                                                                  |
| `works task comment <task> [text]` | Writes on a Task; `--file <path>` takes the text from a file                                                   |
| `works task run <task>`            | Starts its Agent now; `--wait` follows the run until it ends                                                   |
| `works task move <task> <status>`  | Gives it another status                                                                                        |
| `works task diff <task>`           | Prints what it changed, as a patch                                                                             |
| `works task open <task>`           | Prints its address in the web app                                                                              |

`<task>` is the number (`T-12`, `t-12` or `12`) or the id. A number is yours alone: two people can both have a T-12, so a Task of somebody else needs its id. The commands look in the [organization you work in](./commands.md#organizations-org).

Every command takes `--json` and works in a script. The exit codes are the ones of every script command: `0` done, `1` failed or refused, `2` something missing or wrong on the command line, `124` waited too long.

## Find Tasks

```bash
works task list --status todo,in-progress --priority p0,p1
works task list --work my-site --search redirect
works task list --agent Builder --json | jq -r '.data.data[].slug'
```

| Option                | Meaning                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `--status <list>`     | `backlog`, `todo`, `in_progress`, `in_review`, `blocked`, `done`, `cancelled`, separated by commas |
| `--priority <list>`   | `p0` to `p4`, separated by commas                                                                  |
| `--work <work>`       | Short name or id of a Work                                                                         |
| `--agent <agent>`     | Name or id of an Agent                                                                             |
| `--mission <id>`      | Id of a Mission                                                                                    |
| `--search <text>`     | Text in the number, title or description                                                           |
| `--view <view>`       | `mine` (the default: your own Tasks), `shared` with you, or all you may read in the `organization` |
| `--limit`, `--offset` | How many, 50 when you say nothing and 200 at most, and how many to skip                            |

## Write a Task

`--title` is needed. `--description <text>` or `--file <path>` gives the details, `--work`, `--agent`, `--mission` and `--parent <task>` say where it belongs, `--priority` and `--label <label...>` sort it. The command prints the number and the address.

## Start it and follow the run

`works task run T-12` starts the Agent of the Task. When the Task has several Agents, or none, name one with `--agent`. A run can also wait: for a free place, for credits, or because the Agent is paused. The command says which.

`--wait` prints what the Agent writes and does until the run ends. Ctrl+C stops the watching, never the run. The exit code is `0` only when the run did its work. It is `1` when the run failed, when somebody stopped it, and when the Agent stopped with a question for you. [`works inbox`](./inbox-commands.md) shows the question and sends your answer. `--timeout <minutes>` gives up watching after that time with exit code `124`.

```bash
works task run T-12 --wait --timeout 60 && works task diff T-12 > change.patch
```

`works task diff` prints the patch alone on standard output and the totals on standard error. A file without lines to show, such as a picture, is named on standard error and stays out of the patch, so `git apply` takes the rest. The platform cuts a very large change; the command then says so and names the pull request.

## Move it

`works task move T-12 in_review` takes the same words as `--status`. Moving a Task to `in_progress` starts its Agents, as on the board. When the platform refuses, for example because an approval is missing, the command prints its reason and changes nothing.
