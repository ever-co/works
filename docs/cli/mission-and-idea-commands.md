---
id: mission-and-idea-commands
title: CLI Mission and Idea Commands
sidebar_label: Mission and Idea Commands
sidebar_position: 8
description: Write down an Idea, build it into a Work, and create, run, pause and complete Missions from your terminal with works idea and works mission.
---

# CLI Mission and Idea Commands

An [Idea](../features/ideas.md) is a thought that can become a Work. A [Mission](../features/missions.md) keeps finding such Ideas for you. `works idea` and `works mission` take you from the thought to the Work without leaving the terminal.

```bash
works idea add "A directory of quiet cafes in Lyon"
works idea build 5d0c… --wait
works mission create --description "Find what readers of my cafe guide miss" --schedule "0 9 * * 1"
```

Every command takes `--json` and works in a script. The exit codes are the ones of every script command: `0` done, `1` failed or refused, `2` something missing or wrong on the command line, `124` waited too long.

## Ideas

| Command                     | What it does                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `works idea list`           | Lists the Ideas that are not built yet; `--status`, `--mission <id>`, `--search <text>` and `--view` narrow it |
| `works idea add [text]`     | Saves an Idea; `--file <path>` takes the text from a file, `--into <work>` names a Work it should improve      |
| `works idea show <idea>`    | Prints an Idea, why its build failed, and the Works that came of it                                            |
| `works idea build <idea>`   | Builds it into a new Work, or into the Work it was written for                                                 |
| `works idea dismiss <idea>` | Takes it off the list                                                                                          |

`<idea>` is the id from the list. `--status` takes `pending`, `queued`, `building`, `failed`, `accepted` (it became a Work) and `dismissed`, separated by commas.

`works idea build` first prints what it will do: the kind of the new Work or the Work it improves, the plugins it uses, the recommended ones that still need a key or an account, and the ones the last build went without. Then it asks once; `--yes` skips the question. `--kind <kind>` chooses another kind, `--into <work>` improves a Work instead of creating one.

`--wait` stays until the Work is ready and prints its address. The exit code is `1` when the build failed, with the reason and the page where you solve it. `--timeout <minutes>` gives up waiting for a new Work after that time with exit code `124`; an improvement is followed for 30 minutes at most. Ctrl+C stops the waiting, never the build.

On an installation that does not build Ideas by itself, or when your Work Agent is off, the command starts nothing. It prints the address of the form that creates the Work from the Idea.

## Missions

| Command                            | What it does                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `works mission list`               | Lists your Missions; `--status`, `--search <text>` and `--view` narrow it                                |
| `works mission show <mission>`     | Prints a Mission with its budget and its Works                                                           |
| `works mission create`             | Creates one from `--description <text>` or `--file <path>`; `--title <title>` names it                   |
| `works mission run <mission>`      | Runs it now, whatever its schedule says                                                                  |
| `works mission pause <mission>`    | Stops its schedule until you resume it                                                                   |
| `works mission resume <mission>`   | Lets it go on                                                                                            |
| `works mission complete <mission>` | Closes it for good after asking once; `--outcome <outcome>` says how it went, `--yes` skips the question |

`<mission>` is the id from the list. `--schedule "<cron>"` makes a Mission that runs by itself; without it the Mission runs once, when you start it. `--auto-build` lets it build the Ideas it finds without asking you, which spends credits.

`works mission run` prints how many Ideas and Tasks the run brought. It ends with exit code `1` when nothing came of it, for example because the Mission already has as many open Ideas as it may have.
