---
id: index
title: CLI Overview
sidebar_label: Overview
sidebar_position: 1
description: The Ever Works CLI at a glance, its command groups (auth, org, work, task, agent, inbox, mission, idea, plugins, fleet, completion, kb), the published version and Node requirement, and how the API URL is actually resolved.
---

# Ever Works CLI

The **Ever Works CLI** (`ever-works-cli`) is a command-line interface that allows you to interact with the Ever Works Platform directly from your terminal. It provides commands for managing Works, Tasks, Agents, your Inbox, Missions, Ideas, authentication, content generation, the Knowledge Base, and the computers you enrolled in Fleet.

It installs one program under two names, `works` and `ever-works`, and talks to the same REST API the dashboard uses, signed in as you. These command groups are wired in `apps/cli/src/main.ts`: **`auth`**, **`org`**, **`work`**, **`task`**, **`agent`**, **`inbox`**, **`mission`**, **`idea`**, **`plugins`**, **`fleet`**, **`completion`** and **`kb`**. Anything the CLI has not grown a command for is still reachable over the [API](../api/index.md), the [MCP server](../features/mcp-server.md), or the dashboard.

For a step-by-step walkthrough from install to a deployed site, follow the [CLI Quickstart](../guides/cli-quickstart.md).

## At a glance

| Item             | Value                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| npm package      | `ever-works-cli`                                                                                           |
| Version          | `0.1.5`                                                                                                    |
| Commands         | `works` and `ever-works`, the same program                                                                 |
| Node.js          | `>=20.0.0` (the bundle is built for the `node20` target)                                                   |
| License          | MIT                                                                                                        |
| Command groups   | `auth`, `org`, `work`, `task`, `agent`, `inbox`, `mission`, `idea`, `plugins`, `fleet`, `completion`, `kb` |
| Credentials file | `~/.ever-works/.credentials.json` (file `0600`, directory `0700`)                                          |
| Source           | `apps/cli` in the Ever Works monorepo                                                                      |

## Installation

You can install the CLI globally using npm:

```bash
npm install -g ever-works-cli
```

This installs `works` and `ever-works`, two names for the same program. These pages write `works ...`; `ever-works ...` does the same, and so does `ever works ...` with an [Ever CLI](https://github.com/ever-co/cli) that forwards to product command lines (`ever-cli` 0.0.13 on npm does not yet). Version `0.1.5` installs only `ever-works`: the short name comes with the version after it.

Or run it directly via npx:

```bash
npx ever-works-cli <command>
```

With pnpm: `pnpm dlx ever-works-cli <command>`.

Confirm the install with `works --version`, which prints the version of the installed package.

## Basic Usage

To see the available commands:

```bash
works --help
```

Output:

```text
Usage: works [options] [command]

Ever Works CLI - Open Work Builder Platform

Options:
  -V, --version       output the version number
  --org <short-name>  Organization for this one command, or "personal" (default:
                      $EVER_WORKS_SCOPE_SLUG, then "works org use")
  -h, --help          display help for command

Commands:
  auth                Authentication commands
  org                 Choose the organization you work in (list, use)
  work                Work management commands
  task                Tasks: list, show, create, comment, run, move, diff, open
  agent               Agents: list, show, runs, run, follow, stop, steer, pause, resume, budget
  inbox               Inbox: list, show, reply, read, archive
  mission             Missions: list, show, create, run, pause, resume, complete
  idea                Ideas: list, add, show, build, dismiss
  plugins [options]   Manage plugins
  fleet               Your computers
  completion <shell>  Print a shell completion script (bash, zsh or fish)
  kb [options]        Knowledge Base commands (list, get, upload, lock, unlock)
  help [command]      display help for command

`ever-works ...` does the same.
```

Running `works` with no arguments prints the same help on stdout and exits `0`, like `works --help`. Running `works work` with no subcommand prints that group's own menu of fifteen commands and exits `0`; the other groups (`auth`, `org`, `task`, `agent`, `inbox`, `mission`, `idea`, `plugins agent-plugins`, `fleet` and its families, `kb`) print their help and exit `1`. Every group accepts `--help`, and so does every subcommand: `works kb upload --help`.

## Command groups

| Group        | Invoke                               | Covers                                                                                                                                                      | Reference                                                      |
| ------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `auth`       | `works auth …`                       | Browser (OAuth), manual or Ever ID login, session status, logout                                                                                            | [Auth Commands](./auth-commands.md)                            |
| `org`        | `works org …`                        | The organization your commands work in: list yours, choose one                                                                                              | [Command Reference](./commands.md#organizations-org)           |
| `work`       | `works work …`                       | Create, generate, update, deploy and delete a Work; submit and remove items; register a repository                                                          | [Work Commands](./work-commands.md)                            |
| `task`       | `works task …`                       | List, open, write, comment on, start and move your Tasks                                                                                                    | [Task Commands](./task-commands.md)                            |
| `agent`      | `works agent …`                      | See what your Agents do, start, follow, steer, stop, pause and resume them                                                                                  | [Agent Commands](./agent-commands.md)                          |
| `inbox`      | `works inbox …`                      | Read what your Agents ask you and answer it                                                                                                                 | [Inbox Commands](./inbox-commands.md)                          |
| `mission`    | `works mission …`                    | Create, run, pause and complete Missions                                                                                                                    | [Mission and Idea Commands](./mission-and-idea-commands.md)    |
| `idea`       | `works idea …`                       | Write down Ideas and build them into Works                                                                                                                  | [Mission and Idea Commands](./mission-and-idea-commands.md)    |
| `plugins`    | `works plugins …`                    | Browse, enable and configure plugins; distribution and Agent Plugins subcommands                                                                            | [Plugin Commands](./plugin-commands.md)                        |
| `kb`         | `works kb …`                         | List, read, write, upload and lock Knowledge Base documents on a Work                                                                                       | [MCP & CLI Reference](../kb/mcp-cli-reference.md)              |
| `fleet`      | `works fleet …`                      | Your computers: status, nodes, sessions, commands, checkouts, logs, services, Docker, ports, schedules, virtual and cloud computers, usage, Actions runners | [Command Reference](./commands.md#fleet-fleet)                 |
| `completion` | `works completion <bash\|zsh\|fish>` | Shell completion for every command above                                                                                                                    | [Command Reference](./commands.md#shell-completion-completion) |

Most `work` and `plugins` commands are **interactive** at a terminal: they ask for what you leave out. The commands you can safely put in a script are `org`, `work list`, `work register`, `work create`, `work import` with `--yes`, the `work` commands that take `[work]` in the table below (name the Work and add `--yes`), all of `task` and `agent`, `inbox` except the answer to an approval or an escalation, all of `mission` and `idea` (add `--yes` where a command asks), all of `kb`, `fleet` except `session attach`, `completion`, `auth status` and `auth logout`; see [Scripting the CLI](../guides/cli-quickstart.md#scripting-the-cli). A `fleet` command that takes `--yes` asks for its confirmation only on a terminal; in a script, pass the confirmation flag (`--yes`, `--confirm-name`, or `--confirm` for checkouts), or the command exits without doing anything.

### `auth`

| Command             | Options                                    | What it does                                                                                                           |
| ------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `works auth login`  | `--api-url <url>`, `--manual`, `--ever-id` | OAuth in the browser by default; `--manual` prompts for a pasted token; `--ever-id` shows a code to approve at Ever ID |
| `works auth logout` | none                                       | Deletes `~/.ever-works/.credentials.json`                                                                              |
| `works auth status` | none                                       | Prints the stored identity, API URL and token expiry when known, then verifies the token against the API               |

### `org`

| Command                      | Options              | What it does                                                                      |
| ---------------------------- | -------------------- | --------------------------------------------------------------------------------- |
| `works org list`             | `--json`             | Lists your organizations and marks the one you work in                            |
| `works org use <short-name>` | none                 | Every following command works in that organization; `personal` takes you back     |
| any command                  | `--org <short-name>` | That one command works in the organization; `EVER_WORKS_SCOPE_SLUG` does the same |

### `work`

| Command                          | Arguments and options                                                                                                                          | What it does                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `works work create`              | `--name`, `--slug`, `--description`, `--git-provider`, `--deploy-provider`, `--owner`, `--yes`, `--json`                                       | Creates a Work and its repository                                  |
| `works work import`              | `<repository>`, `--name`, `--link`, `--owner`, `--git-provider`, `--yes`, `--json`                                                             | Makes a Work from a repository you already have                    |
| `works work list`                | `--limit <limit>` (default `20`), `--search`, `--all`, `--json`                                                                                | Lists the Works you own or share                                   |
| `works work generate`            | `[work]`, `--prompt`, `--prompt-file`, `--method`, `--provider`, `--field`, `--pull-request`, `--wait`, `--yes`, `--json`                      | Starts the content-generation pipeline for a Work                  |
| `works work status`              | `[work]`, `--wait`, `--json`                                                                                                                   | Shows the current pipeline state for a Work                        |
| `works work update`              | `[work]`, `--yes`, `--json`, `--method`, `--pull-request`                                                                                      | Updates a Work and syncs its repository                            |
| `works work update-website`      | `[work]`, `--yes`, `--json`                                                                                                                    | Updates only the website repository                                |
| `works work deploy`              | `[work]`, `--yes`, `--json`, `--provider`, `--team`                                                                                            | Triggers a deployment of the Work's website                        |
| `works work items list`          | `[work]`, `--search`, `--category`, `--limit`, `--all`, `--json`                                                                               | Lists the items of a Work                                          |
| `works work items export`        | `[work]`, `--output`, `--format`, `--force`, `--json`                                                                                          | Writes the items of a Work to a CSV or Excel file                  |
| `works work items import`        | `[work]`, `--file`, `--update-existing`, `--check`, `--yes`, `--json`                                                                          | Checks a CSV or Excel file, then imports its items                 |
| `works work submit-item`         | `[work]`, `--name`, `--url`, `--description`, `--category` and more, `--file`, `--replace-existing`, `--yes`, `--json`                         | Submits an item, or the items of a file, to a Work                 |
| `works work remove-item`         | `[work]`, `--yes`, `--json`, `--item`, `--reason`                                                                                              | Removes an item from a Work                                        |
| `works work regenerate-markdown` | `[work]`, `--yes`, `--json`                                                                                                                    | Regenerates the Work's readme markdown                             |
| `works work plugins`             | `[work]`, `--yes`, `--json`, `--enable`, `--capability`, `--disable`                                                                           | Enables, disables and configures plugins for one Work              |
| `works work delete`              | `[work]`, `--yes`, `--json`, repository options, `--force`, `--reason`                                                                         | Deletes a Work                                                     |
| `works work register`            | `--repo <url>` (required), `--github-token <token>`, `--email`, `--agent-id`, `--webhook-url`, `--subdomain`, `--idempotency-key`, `--api-url` | Zero-friction registration from a repo carrying `.works/works.yml` |

`[work]` is the short name or the id of a Work. Without it you pick the Work from a list you can search. [Use the commands from a script](./work-commands.md#use-the-commands-from-a-script) explains `--yes`, `--json` and the exit codes.

`work register` never asks anything. It falls back to `$GITHUB_TOKEN` when `--github-token` is omitted, and refuses to send that token over plain `http:` to anything but a loopback host.

### `plugins`

| Command                                   | Arguments and options                                                                           | What it does                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `works plugins`                           | `-c, --category <category>`                                                                     | Searchable browser: enable, disable and configure your plugins |
| `works plugins catalog`                   | none                                                                                            | Lists distributable plugins offered by the registry            |
| `works plugins install <pluginId>`        | `--version <semver>`, `--integrity <sha512>`, `--source <npm\|github-packages>` (default `npm`) | Installs a distributable plugin                                |
| `works plugins uninstall <pluginId>`      | none                                                                                            | Uninstalls a distributable plugin                              |
| `works plugins install-status <pluginId>` | none                                                                                            | Shows the install-lifecycle row for a plugin                   |
| `works plugins agent-plugins list`        | `-s, --search <text>`                                                                           | Lists installed Agent Plugins packages                         |
| `works plugins agent-plugins findings`    | none                                                                                            | Shows every validation finding across installed packages       |
| `works plugins agent-plugins catalog`     | `-s, --search <text>`                                                                           | Shows the skills these packages contribute to the catalog      |
| `works plugins agent-plugins descriptor`  | `-o, --output <dir>`, `-u, --url <url>`                                                         | Writes the Ever Works MCP server as an Agent Plugins package   |

The distribution subcommands only find plugins to install when the platform runs in dynamic plugin mode (`PLUGIN_DISTRIBUTION_MODE=dynamic`).

### `kb`

| Command                             | Arguments and options                                                                                       | What it does                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `works kb list <work>`              | `--class <class>`, `--tag <tag>`, `--q <query>`, `--limit <n>` (default `20`), `--offset <n>` (default `0`) | Lists Knowledge Base documents, with blended search    |
| `works kb get <work> <idOrPath>`    | `--json`                                                                                                    | Prints a document as rendered markdown, or the raw DTO |
| `works kb create <work> <path>`     | `--title <title>` and `--file <path>` (required), `--class <class>`, `--json`                               | Writes a new document from a Markdown file             |
| `works kb update <work> <document>` | `--file`, `--title`, `--class`, `--status`, `--based-on <contentHash>`, `--json`                            | Changes the text, title, class or status of a document |
| `works kb upload <work> <filePath>` | `--title <title>`, `--class <class>`                                                                        | Uploads a local file into the Work's Knowledge Base    |
| `works kb lock <work> <idOrPath>`   | `--mode <full\|additions-only>` (required)                                                                  | Locks a document, fully or for additions only          |
| `works kb unlock <work> <idOrPath>` | none                                                                                                        | Removes the lock                                       |

`<idOrPath>` accepts either the document UUID or its path, for example `runbooks/deploy.md`.

### `fleet`

`works fleet` reaches the computers you enrolled in Fleet, or that are shared with you, with the same routes and refusals as the Fleet pages of the web app and the MCP server. Its families are `status`, `nodes`, `session`, `commands`, `checkouts`, `logs`, `services`, `processes`, `docker`, `ports`, `operations`, `tools`, `schedules`, `tasks`, `virtual`, `cloud`, `usage` and `runners`.

Every fleet command except `session attach` accepts `--json`; computers are named with `--on <id or name>`; exit codes are `0` success, `1` failed or refused, `2` a bad value or a missing `--yes` or `--confirm-name`, and `124` timed out. The full list of commands and options is in the [Command Reference](./commands.md#fleet-fleet), and what each family does is in [Fleet](../features/fleet.md).

### `completion`

`works completion bash`, `zsh` or `fish` prints a completion script built from the commands this CLI registers. It needs no session and sends nothing anywhere.

## Configuration

By default, the CLI tries to connect to the platform API at `http://localhost:3100`. You can override this during login:

```bash
works auth login --api-url https://api.your-platform.com
```

More precisely, `--api-url` defaults to the `API_URL` value **compiled into the build**. The source default is `http://localhost:3100` (`apps/cli/src/utils/constants.ts`), and `apps/cli/build.js` inlines whatever `$API_URL` and `$WEB_URL` are set at build time, so a build produced for the hosted platform ships hosted defaults, while the repo default targets a local stack. Point it at the hosted API explicitly with:

```bash
works auth login --api-url https://api.ever.works
```

How the API URL is resolved, in order:

| Source                            | Applies to                    | Notes                                                               |
| --------------------------------- | ----------------------------- | ------------------------------------------------------------------- |
| `credentials.apiUrl`              | every authenticated request   | Written at login; the HTTP client switches the base URL to it       |
| `--api-url`                       | `auth login`, `work register` | Sets the URL for that command and, on login, for the stored session |
| `$EVER_WORKS_API_URL`             | `work register` only          | Read from the environment; falls back to `https://api.ever.works`   |
| `API_URL` compiled into the build | everything else               | Repo default `http://localhost:3100`                                |

Two details worth knowing:

- **Pass the origin only.** Use `https://api.ever.works`, not `https://api.ever.works/api`. The HTTP client adds `/api` only when the URL does not already end with it, but `work register` appends `/api/register-work` to the URL as given, so an `/api` suffix there sends the request to `/api/api/register-work`.
- **Tokens are never sent in cleartext off-box.** The shared HTTP client, the Ever ID login and `work register` all refuse to send a token when the URL is `http:` and the host is not loopback. Use an `https://` URL for anything remote.

Credentials live in `~/.ever-works/.credentials.json`, written with mode `0600` inside a `0700` directory. They are validated on every load: an empty file, or a JWT whose time is over, is removed and you are asked to log in again. Requests time out after 30 seconds, and any `401` prints `Authentication failed. Please login again with "works auth login".` before exiting `1`.

The `WEB_URL` compiled into the build decides which web app the OAuth page opens against (repo default `http://localhost:3000`); there is no flag for it.

## Prerequisites

- **Node.js** v20 or higher: the published package declares `engines.node: ">=20.0.0"` and the bundle targets `node20`
- A running instance of the **Ever Works Platform API** (locally or remote)
- A **git provider** connected in the dashboard at `/settings/plugins/git-provider` before `work create`, `work import` or `work generate`
- An **AI provider** connected at `/settings/plugins/ai-provider` before `work generate`
- The **editor** role or higher on a Work for write commands; `work delete` is owner-only

## How to install and run your first command

1. Install the binary and confirm the version: `npm install -g ever-works-cli && works --version`.
2. In the dashboard, open `/settings/plugins/git-provider` and enable a git provider, then `/settings/plugins/ai-provider` and enable an AI provider with your key.
3. Sign in: `works auth login --api-url https://api.ever.works`. A browser tab opens, you authenticate, and the success page closes itself after 15 seconds.
4. Verify the session: `works auth status`. It prints your email and the API URL (and the remaining token lifetime when the token carries one), then checks the token against the API.
5. List what you already have: `works work list --limit 5`.
6. Create a Work: `works work create`, answering the prompts for name, slug and repository.
7. Generate its content: `works work generate`, then poll with `works work status` or watch the run at `/works/:id` in the dashboard.
8. Publish it: `works work deploy`.
9. Optionally seed its Knowledge Base: `works kb upload <work> ./brand/voice.md --class brand`.

## What the CLI does not cover yet

There are no commands to manage Teams or Memory. There is no `work import`, and no `kb create` / `kb update`. Drive those from the dashboard, the [API](../api/index.md), or the [MCP server](../features/mcp-server.md). `auth login --manual` accepts a session token or a platform API key. The full list of gaps, each with its supported alternative, is in [CLI Quickstart](../guides/cli-quickstart.md#what-the-cli-cannot-do-yet).

## Related

- [CLI Quickstart](../guides/cli-quickstart.md) · [CLI Commands](./commands.md) · [Auth Commands](./auth-commands.md) · [Work Commands](./work-commands.md)
- [Plugin Commands](./plugin-commands.md) · [Generation Commands](./generation-commands.md) · [Internal CLI Reference](./internal-cli.md)
- [Fleet](../features/fleet.md) · [Fleet Agent Tools](../features/fleet-agent-tools.md) · [Ever ID](../features/ever-id.md)
- [Knowledge Base: MCP & CLI Reference](../kb/mcp-cli-reference.md) · [Knowledge Base: User Guide](../kb/user-guide.md) · [Knowledge Base & Memory](../features/knowledge-base.md)
- [API Overview](../api/index.md) · [MCP Server](../features/mcp-server.md) · [MCP Server Setup](../guides/mcp-server-setup.md) · [Plugins](../features/plugins.md)
- [Creating a Work](../features/creating-a-work.md) · [Self-Host with Docker & Kubernetes](../guides/self-host-docker-kubernetes.md)
