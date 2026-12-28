---
id: inbox-commands
title: CLI Inbox Commands
sidebar_label: Inbox Commands
sidebar_position: 7
description: Read what your Agents ask you and answer it from your terminal with works inbox.
---

# CLI Inbox Commands

An Agent that needs you puts a message in your [Inbox](../features/inbox.md) and waits. `works inbox` shows these messages and sends your answer, so the work goes on without leaving the terminal.

```bash
works inbox list --unread
works inbox show 7c0f…
works inbox reply 7c0f… "Use the staging database"
```

| Command                              | What it does                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `works inbox list`                   | Lists your messages, the newest first, and how many you have not read                                           |
| `works inbox show <message>`         | Prints one message with the answers to choose from; it stays unread                                             |
| `works inbox reply <message> [text]` | Sends your answer; `--choose <answer>` picks one the message offers, `--file <path>` takes the text from a file |
| `works inbox read <message>`         | Marks it as read; `--undo` marks it as unread again                                                             |
| `works inbox archive <message>`      | Puts it away; `--undo` brings it back                                                                           |

`<message>` is the id from the list.

`works inbox list` takes `--unread`, `--task <task>` (`T-12` or an id), `--kind <kind>` (`question`, `approval`, `escalation`, `notice`, `mention`, `assignment`, `email` or `other`), `--status <status>` (`open`, `answered` or `archived`) and `--limit <n>`. Archived messages appear only with `--status archived`.

## Answer a question

A question may offer answers. `works inbox show` lists them, and `--choose` takes the short word or the whole label. You can add a text to the choice, or write only a text. A session on one of your computers takes only one of the two. When an Agent works on with your answer, the command prints how to follow it.

An answer is sent once. When the message was already answered, the command says when, prints the answer it got, and ends with exit code `1`.

## Approvals and escalations

An approval lets work go out, so a person decides it. At a terminal the command repeats your choice and asks once more. It never does so in a script, with `--json` or when an Agent runs it: it ends with exit code `2` and prints the address of the message in the web app. There is no option that skips the question, and none that answers several messages at once. With an API key instead of a sign-in the platform refuses these answers.

Every command takes `--json`. The exit codes are the ones of every script command: `0` done, `1` failed or refused, `2` something missing or wrong on the command line.
