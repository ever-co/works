---
id: commands
title: CLI Commands
sidebar_label: Commands
sidebar_position: 2
description: 'Every command group in the Ever Works CLI: auth, org for the organization you work in, work (including register and per-Work plugins), the account-level plugins group, fleet for your computers, completion, and the kb Knowledge Base group, with their options and exit codes.'
---

# CLI Command Reference

This page lists all available commands in the Ever Works CLI.

The command is `works`, from the npm package `ever-works-cli`; `ever-works ...` and `ever works ...` do the same (see [Installation](./index.md#installation)). Seven command groups are registered in `apps/cli/src/main.ts`:

| Group        | Entry point                          | What it covers                                                                     |
| ------------ | ------------------------------------ | ---------------------------------------------------------------------------------- |
| `auth`       | `works auth …`                       | Browser, manual or Ever ID login, session status, logout                           |
| `org`        | `works org …`                        | The organization you work in: list, choose                                         |
| `work`       | `works work …`                       | The Work lifecycle, plus per-Work plugin management and repository registration    |
| `plugins`    | `works plugins …`                    | Account-level plugin enable and configure, distribution and Agent Plugins commands |
| `fleet`      | `works fleet …`                      | Your computers: sessions, commands, checkouts, machines, schedules, runners, costs |
| `completion` | `works completion <bash\|zsh\|fish>` | A shell completion script for the whole command tree                               |
| `kb`         | `works kb …`                         | Knowledge Base documents on a Work: list, read, upload, lock, unlock               |

Every command that talks to the API uses the session stored by `works auth login`, and every such request is sent to `<api-url>/api`: the HTTP client appends `/api` to the stored API URL when it is missing (`apps/cli/src/services/http-client.ts`). The commands that need no session are `auth login`, `auth logout`, `auth status`, `work register` (it uses a GitHub token), `fleet tools` and `completion`. Dashboard routes referenced below are written without the locale prefix: the address bar shows `/en/works/:id/kb`, this page says `/works/:id/kb`.

## Authentication (`auth`)

Manage your session with the Ever Works Platform.

### Login

Log in to the platform. Supports browser-based OAuth (the default), manual token entry, and an Ever ID code shown in the terminal.

```bash
works auth login [options]
```

**Options:**

- `--api-url <url>`: The API URL to connect to. The default is the `API_URL` compiled into the build; the source default is `http://localhost:3100`.
- `--manual`: Skip the browser and enter a session token or API key at a prompt.
- `--ever-id`: Sign in with Ever ID using a code shown in the terminal. It cannot be combined with `--manual`.

**Example:**

```bash
# Standard login (opens browser)
works auth login

# Login to a remote production server
works auth login --api-url https://api.ever.works

# Paste a token at a prompt (a machine without a browser)
works auth login --manual

# Approve a code at Ever ID from any device
works auth login --ever-id
```

`--manual` asks for the API URL and the token at a prompt. See [CLI Authentication Commands](./auth-commands.md) for each flow.

### Logout

Log out of the current session and remove stored credentials.

```bash
works auth logout
```

### Status

Check the current authentication status and see who is logged in. It also checks the token against the API.

```bash
works auth status
```

## Organizations (`org`)

Choose the organization your commands work in. Without a choice you work in your personal workspace.

```bash
works org list            # your organizations; * marks the one you work in
works org use acme        # every command from now on works in acme
works org use personal    # back to your personal workspace
```

`acme` is the short name `works org list` shows, the same one the dashboard writes in `/org/acme/dashboard`. `works org use` refuses a name that is not in that list. The choice is stored next to your session in `~/.ever-works/.credentials.json`. Signing in again as the same person keeps it; signing in as somebody else, or signing out, clears it. `works org list --json` prints `{ "ok": true, "data": { "current": "acme", "organizations": [{ "id", "slug", "name" }] } }`.

For one command only, add `--org` before the group or after the command, or set `EVER_WORKS_SCOPE_SLUG`, the variable the [MCP server](../features/mcp-server.md#organization-scope) reads too:

```bash
works work create --org acme
works --org acme work create
EVER_WORKS_SCOPE_SLUG=acme works work create
works --org personal work create
```

`--org` wins over the variable, and the variable wins over `works org use`. A text that cannot be a short name stops the command with exit code `2`.

What the choice changes: a new Work is created in that organization, and what the API keeps per organization is read and written there. `works work list` still lists every Work you can open, whichever organization it belongs to. When the API refuses the organization, the command says which one it was and how to choose another.

`auth`, `org`, `completion`, `work register` and `fleet tools` have no use for the option, so they do not take it after their name. `works fleet runners install` has an `--org` of its own, the GitHub organization of the runner, so there write yours first: `works --org acme fleet runners install …`.

## Work Management (`work`)

Create, manage, and generate content for your Works. Running `works work` without a subcommand prints the list of subcommands.

Commands on one Work take its short name or its id as their first argument (`works work deploy recipes`). Without it you pick the Work from a list you can search. `--yes` skips the confirmation and `--json` prints one object for a script; see [Use the commands from a script](./work-commands.md#use-the-commands-from-a-script).

### Create

Create a new Work project. It asks for what you leave out; a script gives at least the name and the description.

```bash
works work create [--name <name>] [--slug <slug>] [--description <text>] [--git-provider <id>] [--deploy-provider <id>] [--owner <login>] [--yes] [--json]
```

**What it does:**

1. Loads the git and deploy providers and checks which git providers are connected.
2. Asks for the git provider, then the deploy provider when the API lists one.
3. Asks for the name, URL slug and description, then the owner: your personal account or an organization of the git provider.
4. Creates the Work (`POST /api/works`). When the slug is taken, it offers an incremented slug, a slug you type, or cancel.

### Import

Make a Work from a repository you already have.

```bash
works work import <repository> [--name <name>] [--link] [--owner <login>] [--git-provider <id>] [--yes] [--json]
```

**What it does:**

1. Reads the repository (`POST /api/works/import/analyze`) and shows its kind, the number of items and categories, and names that are already taken.
2. Asks for the name, with one made from the repository as the usual answer, then for a confirmation. Nothing is created before that.
3. Starts the import (`POST /api/works/import`) and prints the id and the address of the new Work.

With `--link` the data repository is used as it is instead of being copied. See [`works work import`](./work-commands.md#works-work-import).

### List

List the Works you own or that are shared with you.

```bash
works work list [--limit <limit>] [--search <text>] [--all] [--json]
```

`--limit` defaults to `20` and must be a positive integer. `--search` finds Works by name, short name or description, and `--all` shows every Work. Each Work is printed with its short name and its id.

### Generate

Start the AI content generation pipeline for a Work. This is the core command to populate your Work with data.

```bash
works work generate [work] [--prompt <text> | --prompt-file <path>] [--method create-update|recreate] [--provider <capability=plugin>] [--field <name=value>] [--pull-request] [--wait] [--yes] [--json]
```

**Interactive Flow:**

1. Select a Work from the list; you need the `editor` role or higher, and no generation may be running.
2. Pick the pipeline (when there is more than one) and the providers for each category.
3. Enter the generation prompt and any fields the pipeline defines.
4. For a Work generated before, choose the generation method and whether to update with a pull request.
5. Confirm the summary; the generation pipeline starts on the server.

Each option answers one of these questions; `--provider` and `--field` can be repeated. With `--wait` the command follows the generation and ends with exit code `1` when it failed; otherwise use `work status` to track progress. See [CLI Generation Commands](./generation-commands.md#generate-content).

### Status

Check the status of a Work, including the current state of any running generation pipeline. It polls every 5 seconds for up to 30 minutes.

```bash
works work status [work] [--wait] [--json]
```

`--json` prints the state as it is now. With `--wait` the command ends with exit code `1` when the generation failed.

### Update

Update a Work with its saved settings and synchronize changes with its repository. It asks for the generation method and whether to use a pull request.

```bash
works work update [work] [--method create-update|recreate] [--pull-request] [--yes] [--json]
```

### Update Website

Sync the data repository's content into the Work's website repository, without deploying it.

```bash
works work update-website [work] [--yes] [--json]
```

### Deploy

Trigger a deployment of the Work's website to its deploy provider, choosing one first when the Work has none.

```bash
works work deploy [work] [--provider <id>] [--team <slug>] [--yes] [--json]
```

A deployment that fails ends the command with exit code `1`.

### Items

List the items of a Work, write them to a file, or bring a CSV or Excel file in.

```bash
works work items list [work] [--search <text>] [--category <name>] [--limit <n>] [--all] [--json]
works work items export [work] [--output <file>] [--format csv|xlsx] [--force] [--json]
works work items import [work] --file products.csv [--update-existing] [--check] [--yes] [--json]
```

See [CLI Work Commands](./work-commands.md#works-work-items).

### Submit Item

Submit an item to a Work, or every item of a JSON file with `--file`.

```bash
works work submit-item [work] [--name <name>] [--url <url>] [--description <text>] [--category <name>] [--tags <list>] [--brand <name>] [--brand-logo-url <url>] [--images <list>] [--featured] [--replace-existing] [--yes] [--json]
works work submit-item [work] --file items.json [--replace-existing] [--yes] [--json]
```

The fields of the file are in [CLI Work Commands](./work-commands.md#works-work-submit-item).

### Remove Item

Remove an item from a Work, by its slug.

```bash
works work remove-item [work] [--item <slug>] [--reason <text>] [--yes] [--json]
```

### Regenerate Markdown

Regenerate the `README.md` file for a Work based on the latest data.

```bash
works work regenerate-markdown [work] [--yes] [--json]
```

### Delete

Delete a Work. Only the Work owner can do it. The command asks which of the data, markdown and website repositories to delete as well (none by default) and asks you to type the Work's slug.

```bash
works work delete [work] [--delete-data-repository] [--delete-markdown-repository] [--delete-website-repository] [--force] [--reason <text>] [--yes] [--json]
```

`--yes` replaces every question, but only when the Work is named: `works work delete recipes --yes`. Without the repository options, every repository stays.

### Plugins (per Work)

Manage which plugins a single Work runs, and with which settings.

```bash
works work plugins [work] [--enable <plugin>] [--capability <name>] [--disable <plugin>] [--yes] [--json]
```

This is the terminal counterpart of the **Plugins** tab at `/works/:id/plugins`. `--enable` and `--disable` make one change without the menu, and `--json` lists the plugins of the Work with their ids. Otherwise the flow is interactive:

1. Name the Work or select it from the prompt (Works shared with you are included, with their role badge).
2. If your role on the Work is below **editor**, the command stops with `You do not have permission to perform this action.` followed by `Your role: <role>. Required: editor or higher.`
3. The CLI prints **Active Providers**, the capability to plugin map currently resolved for that Work (for example `search → brave-search`).
4. Each plugin is listed with a filled dot when it is enabled for the Work, a hollow dot when it is not, and its active capabilities in brackets.
5. Select a plugin to act on it.

**Actions:**

| Action                    | Offered when                                                              | What it does                                                                                            |
| ------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `Enable for Work`         | The plugin is not a system plugin and is not yet enabled for the Work     | Enables it; if the plugin declares more than one capability, first asks which capability becomes active |
| `Disable for Work`        | The plugin is not a system plugin and is enabled for the Work             | Asks for confirmation, then disables it for this Work only                                              |
| `Set active capability`   | The plugin declares more than one capability                              | Switches which capability this plugin serves for the Work; the current one is marked `(current)`        |
| `Configure Work settings` | The plugin is enabled for the Work and has visible `global`/`work` fields | Prompts for Work-level settings, showing the inherited user-level value of each field                   |

Each settings prompt offers the inherited value as its default, so pressing Enter saves it as a Work value. To clear a field and inherit again, press Backspace on the empty line, then Enter. Secret fields are masked at the prompt and stored as secret settings. While a plugin is disabled for the Work, the settings entry reads `Configure Work settings (enable plugin first)` and does nothing. See [Settings Inheritance](./plugin-commands.md#settings-inheritance).

### Register

Register a GitHub repository that carries a [`.works/works.yml`](../agent-services/works-yml-schema.md) manifest, creating an account if one does not exist yet, and queue the Work. This is the CLI front door to [zero-friction onboarding](../agent-services/zero-friction-onboarding.md), and the only non-interactive way to go from a repository to a queued Work in one call.

```bash
works work register --repo <https-github-url> [options]
```

**Options:**

| Option                    | Required | Default                                           | Description                                                                    |
| ------------------------- | -------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| `--repo <url>`            | yes      | none                                              | HTTPS GitHub repository URL with `.works/works.yml` at the root                |
| `--github-token <token>`  | no       | `$GITHUB_TOKEN`                                   | GitHub PAT; the command exits `2` when neither the flag nor the env var is set |
| `--email <email>`         | no       | none                                              | Contact email recorded with the onboarding                                     |
| `--agent-id <id>`         | no       | none                                              | Opaque agent identifier for the caller's own bookkeeping                       |
| `--webhook-url <url>`     | no       | none                                              | `https://` URL for signed terminal-status webhooks; rejected if not HTTPS      |
| `--subdomain <slug>`      | no       | none                                              | DNS-safe slug for the assigned subdomain                                       |
| `--idempotency-key <key>` | no       | none                                              | Sent as the `Idempotency-Key` header so a retry is provably a retry            |
| `--api-url <url>`         | no       | `$EVER_WORKS_API_URL` or `https://api.ever.works` | Override the API base URL                                                      |

`$EVER_WORKS_API_URL` is read from the environment when the CLI starts. Pass the origin only (`https://api.ever.works`): this command appends `/api/register-work` to the URL as given.

**Example:**

```bash
export GITHUB_TOKEN=ghp_xxx

works work register \
  --repo https://github.com/acme/awesome-observability \
  --email ops@acme.example \
  --subdomain awesome-observability \
  --idempotency-key 8f5c1c3e-2f0e-4f36-9a1e-0f9a1d9d4c11
```

**What it does:**

1. Resolves the GitHub token from `--github-token` or `$GITHUB_TOKEN` and exits `2` if there is none.
2. Validates the resolved API URL: the token is never sent over cleartext `http://` to anything but a loopback host, and such a URL exits `2`.
3. Sends `POST <api-url>/api/register-work` with the token in the `X-GitHub-Token` header and `repo`, `email`, `agentId`, `webhookUrl` and `subdomain` in the body.
4. On success prints **Onboarding ID**, **Work ID**, **Status**, **Subdomain** and **Status URL**, plus any warnings, and exits `0`. A registration created with `--webhook-url` also prints its **Webhook secret**, once.
5. On rejection prints the server's `code`, `message` and any per-field errors, and exits `1`.

Poll the printed status URL (`GET /api/register-work/:id`, same `X-GitHub-Token` header) to follow the build, or pass `--webhook-url` and let the platform call you.

The webhook secret is the key you check each webhook's signature with (see [Webhook callbacks](../agent-services/zero-friction-onboarding.md#webhook-callbacks)). The API returns it only in the response that created the registration, so the command prints it this one time and never writes it to a file or a log: store it before you close the terminal. A repeat registration of the same repository prints no secret.

A failure at the transport layer (DNS, TLS, a refused connection) never reaches step 5: the command prints `Network error` plus the underlying message and exits `1`. See [Exit Codes](#exit-codes).

Unlike every other `work` command, `work register` authenticates with a **GitHub token** rather than your CLI session, and defaults to the hosted API instead of the URL compiled into the build, so it works on a fresh machine that has never run `works auth login`.

## Tasks (`task`)

`works task` lists, opens, writes, comments on, starts and moves your Tasks: `list`, `show`, `create`, `comment`, `run`, `move`, `diff` and `open`. See [Task Commands](./task-commands.md).

## Agents (`agent`)

`works agent` shows what your Agents do and why one does not work, starts one, follows its run, and stops, pauses and resumes it: `list`, `show`, `runs`, `run`, `follow`, `stop`, `steer`, `pause`, `resume` and `budget`. See [Agent Commands](./agent-commands.md).

## Inbox (`inbox`)

`works inbox` shows what your Agents ask you and sends your answer: `list`, `show`, `reply`, `read` and `archive`. An approval or an escalation needs a person at the terminal. See [Inbox Commands](./inbox-commands.md).

## Missions and Ideas (`mission`, `idea`)

`works idea` writes down an Idea and builds it into a Work: `list`, `add`, `show`, `build` and `dismiss`. `works mission` works with the Missions that find Ideas for you: `list`, `show`, `create`, `run`, `pause`, `resume` and `complete`. See [Mission and Idea Commands](./mission-and-idea-commands.md).

## Plugin Management (`plugins`)

Browse, enable and configure the plugins available to your account. The dashboard equivalents are `/settings/plugins` and `/settings/plugins/:category`.

```bash
works plugins [options]
```

**Options:**

- `-c, --category <category>`: Only load plugins in one category (for example `search`, `ai-provider`, `deployment`).

**Interactive flow:**

1. Plugins are grouped by category in a type-ahead search list; a filled dot marks enabled, a hollow dot disabled.
2. Selecting one prints its ID, version, category, status (`System`, `Enabled` or `Disabled`), description, capabilities and settings-field count.
3. **Enable** prompts for any required settings you have not filled yet, then asks `Auto-enable for all Works?`.
4. **Disable** asks for confirmation. System plugins offer neither action.
5. **Configure settings** is only offered while the plugin is enabled; otherwise the entry reads `Configure settings (enable plugin first)`.

See [CLI Plugin Commands](./plugin-commands.md) for the full interactive reference, including the settings-prompt behaviour.

### Dynamic distribution subcommands

Deployments running with `PLUGIN_DISTRIBUTION_MODE=dynamic` install plugins from a registry at runtime instead of shipping them inside the image. Four non-interactive subcommands map one-to-one onto that REST surface (`apps/cli/src/commands/plugins/dynamic.command.ts`, `apps/api/src/plugins/plugins.controller.ts`):

| Command                             | Arguments  | Options                                                                         | Endpoint                                    |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------- | ------------------------------------------- |
| `plugins catalog`                   | none       | none                                                                            | `GET /api/plugins/catalog`                  |
| `plugins install <pluginId>`        | `pluginId` | `--version <semver>`, `--integrity <sha512>`, `--source <npm\|github-packages>` | `POST /api/plugins/:pluginId/install`       |
| `plugins uninstall <pluginId>`      | `pluginId` | none                                                                            | `DELETE /api/plugins/:pluginId/install`     |
| `plugins install-status <pluginId>` | `pluginId` | none                                                                            | `GET /api/plugins/:pluginId/install-status` |

`--source` defaults to `npm`. `--version` pins an exact release instead of taking the latest; `--integrity` enforces a `sha512-…` hash before the package is trusted.

```bash
works plugins catalog
works plugins install notion-extractor --version 1.2.0
works plugins install-status notion-extractor
works plugins uninstall notion-extractor
```

Every row prints the install state, the source and the installed version:

```mermaid
graph LR
    A[available] -->|install| B[installing]
    B -->|package verified and linked| C[installed]
    B -->|allowlist, integrity or registry failure| D[error]
    C -->|uninstall| A
    D -->|install| B
```

**Refusals to expect:**

| Status    | Meaning                                                                                  |
| --------- | ---------------------------------------------------------------------------------------- |
| `404`     | The deployment is not running in dynamic mode, or the plugin ID is unknown               |
| `409`     | On install: the plugin is not on the allowlist. On uninstall: it is a core/system plugin |
| `424`     | Integrity mismatch: the downloaded package does not match the expected hash              |
| `502/504` | The registry was unreachable or failed                                                   |

Installs are rate-limited to **5 per minute per user**. On a bundled-mode deployment, `GET /api/plugins/catalog` returns an **empty catalog** marked as degraded rather than an error.

### How to install a distributable plugin

1. Confirm the platform runs in dynamic mode: `PLUGIN_DISTRIBUTION_MODE=dynamic` on the API. In bundled mode there is nothing to install and the catalog comes back empty.
2. Add the plugin to the allowlist at `/admin/plugins/allowlist`, otherwise the install is refused with `409`.
3. List what is installable: `GET /api/plugins/catalog`.
4. Install it: `POST /api/plugins/notion-extractor/install`, optionally with a `{"version": "1.2.0", "integrity": "sha512-...", "source": "npm"}` body.
5. Check the lifecycle row: `GET /api/plugins/notion-extractor/install-status`, and wait for `installState: "installed"`; read `installError` when it is `error`.
6. Enable the plugin for your account at `/settings/plugins`, then for a Work with `works work plugins` or the **Plugins** tab at `/works/:id/plugins`.

### Agent Plugins subcommands

`works plugins agent-plugins` inspects packages in the open Agent Plugins format (skills and MCP servers). See [Agent Plugins](../features/agent-plugins.md).

| Command                            | Options                                 | What it does                                                                 |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| `plugins agent-plugins list`       | `-s, --search <text>`                   | Lists installed packages, filtered by package name or skill                  |
| `plugins agent-plugins findings`   | none                                    | Shows every validation finding across installed packages                     |
| `plugins agent-plugins catalog`    | `-s, --search <text>`                   | Shows the skills these packages contribute to the catalog                    |
| `plugins agent-plugins descriptor` | `-o, --output <dir>`, `-u, --url <url>` | Writes the Ever Works MCP server as a package, `./ever-works-mcp` by default |

They are affected by the same problem as the distribution subcommands above. See [Agent Plugins Subcommands](./plugin-commands.md#agent-plugins-subcommands).

## Fleet (`fleet`)

`works fleet` works with the computers you enrolled in Fleet, or that are shared with you, through the same routes, answers and refusals as the Fleet pages of the web app, the Agent tools and the MCP server. What each family does is described in [Fleet](../features/fleet.md) and the pages it links to; this section lists the commands and their options as the CLI declares them (`apps/cli/src/commands/fleet/`).

Several families have a singular alias: `node`, `sessions`, `command`, `checkout`, `log`, `service`, `process`, `port`, `operation`, `schedule` and `task`.

### Common options and output

- `--on <computer>` names a computer by its ID or by its name (case-insensitive).
- `--json` is accepted by every fleet command except `session attach`. The commands built on the shared fleet runner (status, nodes except `git-identity`, `session read`, `session end`, `session rename`, `commands list`, `commands get`, `commands cancel`, logs, services, processes, docker, ports, operations, tools, virtual, cloud, usage and runners) print `{ "ok": true, "data": … }` or `{ "ok": false, "error": { "code", "hint", "details" } }` on stdout. The other commands print the API's answer as JSON directly: `commands run` and `schedules list` print one object per line.
- Without `--json`, the output is a compact table, and a refusal prints its code and hint on stderr.

**Confirmations.** A command the platform wants confirmed is first refused with `confirmation_required` and a summary. For the commands that take `--yes`, the CLI asks once on a terminal (`[y/N]`) and repeats the call; without a terminal it exits `2` with the summary, and you run it again with the flag. A `--confirm-name` is never asked for at a prompt. The checkout commands and `nodes git-identity --set` never ask: without their `--confirm` (or `--confirm-name`) they print what to confirm and exit `1`.

| Flag                    | Meaning                                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--yes`                 | Confirm the command (`-y` also works on `commands run` and `schedules`)                                           |
| `--ack-blast-radius`    | With `--yes`, also accept the wider effect the summary describes                                                  |
| `--confirm-name <name>` | For a destructive command: type the target's exact name. A prompt never stands in for it                          |
| `--confirm`             | The confirmation flag of `checkouts sync`, `checkouts archive`, `checkouts delete` and `nodes git-identity --set` |
| `--no-wait`             | Answer with the operation ID at once; follow it with `fleet operations get <id>`                                  |

**Exit codes.** `0` success, `1` the action failed or was refused, `2` a bad value the command checks itself or a missing `--yes` or `--confirm-name`, `124` a command timed out. A missing required option, such as `--on`, is reported by the argument parser and exits `1`.

### Status, computers and tools

| Command                             | Arguments and options                                                                          | What it does                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `fleet status`                      | none                                                                                           | How the fleet is: computers, what needs a look, the stop switch                      |
| `fleet nodes list`                  | `--own`, `--kind <desktop-node\|node\|k8s>`, `--status <enrolling\|online\|offline\|disabled>` | Lists your computers, and those shared with you unless `--own`                       |
| `fleet nodes get`                   | `--on <computer>` (required)                                                                   | One computer: status, platform, consents, last health, your role                     |
| `fleet nodes health`                | `--on <computer>` (required), `--range <1h\|24h\|7d\|90d>`                                     | A computer's CPU, memory, disk, load, state and its fix; `--range` adds history      |
| `fleet nodes needs-a-look`          | `--on <computer>`                                                                              | What needs a look, on every computer or one                                          |
| `fleet nodes git-identity <nodeId>` | `--set`, `--confirm`, `--fresh`                                                                | Reads a computer's global git identity, or sets it to your Ever Works name and email |
| `fleet nodes wake`                  | `--on <computer>` (required)                                                                   | Wakes an offline computer through another of yours on its network (Wake-on-LAN)      |
| `fleet tools`                       | `--family <family>`, `--planned`                                                               | The fleet tool catalogue shared by Agents, the MCP server and the CLI, read locally  |

`fleet tools` needs no session: the catalogue is built into the CLI. `--planned` adds the tools of families that have not shipped yet.

### Sessions

| Command                                | Arguments and options                                                                                                                       | What it does                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `fleet session list`                   | `--node <id>`, `--state <live\|ended>`, `--limit <n>` (default `50`)                                                                        | Lists sessions on your computers                                                                                                 |
| `fleet session read <id>`              | none                                                                                                                                        | One session: state, computer, and its last screen                                                                                |
| `fleet session attach <sessionId>`     | `--watch`, `--drive` (the default)                                                                                                          | Attaches this terminal to a session; `Ctrl-]` then `d` detaches                                                                  |
| `fleet session question <id>`          | none                                                                                                                                        | Shows what a session is waiting for                                                                                              |
| `fleet session answer <id> [option]`   | `--text <text>`, `--key <key>`                                                                                                              | Answers it with an option ID from `session question`, or free text                                                               |
| `fleet session start`                  | `--task <taskId>` (required), `--node <id>` (required), `--agent <id>`, `--worktree`, `--clone`, `--checkout <id>`, `--message-file <path>` | Hands a Task to an Agent session on one of your computers                                                                        |
| `fleet session actions <id>`           | none                                                                                                                                        | Lists the actions a session offers, and why the others are hidden                                                                |
| `fleet session action <id> <actionId>` | `--prompt-file <path>`                                                                                                                      | Types one action into the session: `commit`, `commitPush`, `pullRequest`, `review`, `fixComments`, `resolveConflicts` or `recap` |
| `fleet session end <id>`               | `--yes`, `--ack-blast-radius`, `--no-wait`                                                                                                  | Ends a session and stops its process                                                                                             |
| `fleet session rename <id> <title>`    | none                                                                                                                                        | Renames a session                                                                                                                |

Without `--agent`, `session start` uses the first Run-with-agent candidate. Without `--message-file`, the first message is prefilled from the Task. See [Fleet Sessions](../features/fleet-sessions.md) and [Tasks and GitHub](../features/fleet-tasks-and-github.md).

### Commands and checkouts

| Command                             | Arguments and options                                                                                     | What it does                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `fleet commands run <command...>`   | `--on <computers>` (required, comma-separated), `--timeout <seconds>`, `--cwd <dir>`, `--yes`             | Runs one command on one or more computers and streams what each prints                               |
| `fleet commands list`               | none                                                                                                      | Your recent commands on your computers                                                               |
| `fleet commands get <id>`           | none                                                                                                      | One command: its runs on each computer and their output                                              |
| `fleet commands cancel <id>`        | none                                                                                                      | Stops a running command on every computer it still runs on                                           |
| `fleet checkouts list`              | `--node <id>`, `--state <creating\|ready\|missing\|archived>`                                             | Lists checkouts (git clones and worktrees) on your computers                                         |
| `fleet checkouts get <id>`          | none                                                                                                      | Shows one checkout                                                                                   |
| `fleet checkouts create`            | `--node <id>` (required), `--repo <url>`, `--worktree-of <checkoutId>`, `--branch <name>`, `--base <ref>` | Creates a fresh clone (`--repo`) or a worktree of a checkout (`--worktree-of`)                       |
| `fleet checkouts sync <id> <op>`    | `--confirm`                                                                                               | `fetch`, `pull` (fast-forward only) or `push`; a pull or push needs `--confirm`                      |
| `fleet checkouts archive <id>`      | `--confirm`                                                                                               | Moves a checkout to the bin; the folder is not touched                                               |
| `fleet checkouts delete <id>`       | `--forget`, `--clean-up`, `--confirm`, `--confirm-name <folder>`                                          | Deletes a checkout Ever Works created, or forgets one found on the computer (`--forget`)             |
| `fleet checkouts changes <id>`      | none                                                                                                      | Shows a checkout's uncommitted diff, read on its computer (at most 1 MiB)                            |
| `fleet checkouts pull-request <id>` | `--title <title>` (required, at most 70 characters), `--body <body>`, `--draft`                           | Opens the pull request of a checkout's pushed branch through the GitHub App, or updates the open one |

Put the command after `--`: `works fleet commands run --on build-01,build-02 -- uname -a`. `--timeout` defaults to 600 seconds (at most 3600) and `--cwd` to the machine owner's home. Without `--json`, each line streams as `<computer> ▸ <line>`, followed by one end line per computer and a summary; the command exits `0` when every computer succeeded, `1` when any failed or was refused, and `124` when any timed out. `checkouts delete --clean-up` only deletes a worktree whose pull request is merged or closed and that no session uses. See [Fleet Commands](../features/fleet-commands.md) and [Fleet Checkouts](../features/fleet-checkouts.md).

### Logs, services, processes, Docker, ports and operations

Every command in this table needs `--on <computer>` except the `operations` ones. The commands that change something, except `operations cancel`, also accept `--yes`, `--ack-blast-radius` and `--no-wait`.

| Command                                          | Arguments and options                                                                                          | What it does                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `fleet logs sources`                             | none                                                                                                           | A computer's log sources: System, Files, Containers, Services                        |
| `fleet logs read`                                | `--source <id>` (required), `--lines <1-500>`, `--filter <text>`                                               | The newest lines of one source, secret-scanned on the machine                        |
| `fleet services list`                            | none                                                                                                           | The services on a computer, failed first                                             |
| `fleet services action <service> <action>`       | `--scope <system\|user>`, `--manager <launchd\|brew>` (macOS)                                                  | `start`, `stop`, `restart`, `enable` or `disable` one service                        |
| `fleet processes list`                           | none                                                                                                           | The processes on a computer, busiest first                                           |
| `fleet processes signal <pid> [signal]`          | none                                                                                                           | Sends a signal to one process: `TERM` by default, `KILL`, `HUP`, `INT` and others    |
| `fleet docker containers`                        | none                                                                                                           | Docker containers on a computer                                                      |
| `fleet docker images`                            | none                                                                                                           | Docker images on a computer                                                          |
| `fleet docker compose`                           | none                                                                                                           | Docker Compose projects on a computer                                                |
| `fleet docker container <container> <action>`    | `--confirm-name <name>`                                                                                        | `start`, `stop`, `restart`, `pause`, `unpause` or `remove` one container             |
| `fleet docker pull <ref>`                        | none                                                                                                           | Pulls an image, for example `nginx:1.27`                                             |
| `fleet docker image-remove <image>`              | none                                                                                                           | Removes an image                                                                     |
| `fleet docker prune`                             | `--unused`                                                                                                     | Removes dangling images, or every image no container uses with `--unused`            |
| `fleet docker compose-action <project> <action>` | `--service <service>`                                                                                          | `up`, `down`, `restart`, `stop`, `start` or `pull` on a Compose project              |
| `fleet ports list`                               | none                                                                                                           | The TCP ports a computer listens on, web servers first                               |
| `fleet ports open <port>`                        | `--target <desktop\|preview-profile>`                                                                          | Opens a computer's web server on that machine, in its desktop or its preview browser |
| `fleet ports preview-close <port>`               | none                                                                                                           | Closes your preview tunnel to a port                                                 |
| `fleet operations list`                          | `--state <running\|done\|failed\|cancelled\|interrupted>`, `--on <computer>`, `--limit <1-100>` (default `20`) | Your recent long operations, newest first, kept one hour after they end              |
| `fleet operations get <id>`                      | none                                                                                                           | One operation: state, progress, result or error                                      |
| `fleet operations cancel <id>`                   | none                                                                                                           | Asks the computer to stop a running operation                                        |

See [Fleet Logs](../features/fleet-logs.md), [Services and Docker](../features/fleet-services-docker.md) and [Fleet Ports](../features/fleet-ports.md).

### Schedules and Tasks

| Command                                | Arguments and options                                                                                                                                                                     | What it does                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `fleet schedules create`               | `--on <computer>`, `--name <name>`, `--command <command>` (all required), `--folder <dir>`, `--every <interval>`, `--at <HH:MM>`, `--weekdays`, `--days <days>`, `--cron <expr>`, `--yes` | Schedules a command on one computer, on that computer's own clock                  |
| `fleet schedules list`                 | `--on <computer>`                                                                                                                                                                         | Your schedules on computers                                                        |
| `fleet schedules get <id>`             | none                                                                                                                                                                                      | One schedule                                                                       |
| `fleet schedules update <id>`          | `--on`, `--name`, `--command`, `--folder`, `--every`, `--at`, `--weekdays`, `--days`, `--cron`, `--yes`                                                                                   | Changes a schedule; `--on` moves it to another computer                            |
| `fleet schedules run <id>`             | `--yes`                                                                                                                                                                                   | Runs a schedule now; the next run does not move                                    |
| `fleet schedules pause <id>`           | `--yes`                                                                                                                                                                                   | Pauses a schedule and keeps its cadence                                            |
| `fleet schedules resume <id>`          | `--yes`                                                                                                                                                                                   | Resumes a paused schedule                                                          |
| `fleet schedules runs <id>`            | none                                                                                                                                                                                      | The last runs of a schedule, newest first                                          |
| `fleet schedules delete <id>`          | `--yes`                                                                                                                                                                                   | Deletes a schedule; its runs stay readable for 30 days                             |
| `fleet tasks handoff-options <taskId>` | `--agent <id>`                                                                                                                                                                            | Where a Task could be fixed: computers (and why not), checkouts, the first message |

The command of a schedule runs in the machine owner's login shell, in their home unless `--folder` is given. When it runs: `--every 30m` (or `1h`), `--at 09:00` with `--weekdays` or `--days mon,wed,fri`, or a five-field `--cron` expression. See [Fleet Schedules](../features/fleet-schedules.md).

### Virtual and cloud computers

| Command                                     | Arguments and options                                                                                                        | What it does                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `fleet virtual list`                        | `--on <host>`                                                                                                                | The virtual computers on one host, or on every host you may see                               |
| `fleet virtual options`                     | `--system <id>`                                                                                                              | Which computers can host a new virtual computer of a system, and why the others cannot        |
| `fleet virtual create <name>`               | `--system <id>` (required), `--on <host>`, `--cpus <2\|4\|8>`, `--memory <4\|8\|16>`, `--disk <64\|128\|256>`, `--yes`       | Creates a virtual computer on a host, or on the host with the most free memory                |
| `fleet virtual start <computer>`            | `--yes`                                                                                                                      | Starts a virtual computer                                                                     |
| `fleet virtual stop <computer>`             | `--yes`                                                                                                                      | Stops a virtual computer                                                                      |
| `fleet virtual power <computer> <action>`   | `--yes`                                                                                                                      | `start` or `stop`                                                                             |
| `fleet virtual resize <computer>`           | `--cpus <n>`, `--memory <gb>`, `--yes`                                                                                       | Changes a stopped virtual computer's CPUs and memory                                          |
| `fleet virtual rebuild <computer>`          | `--yes`                                                                                                                      | Re-creates a Container from the current image, keeping its home and registration              |
| `fleet virtual destroy <computer>`          | `--confirm-name <name>`, `--yes`                                                                                             | Destroys the machine and its disk on the host, then its registration; job history is kept     |
| `fleet cloud providers`                     | none                                                                                                                         | The machine providers enabled for you                                                         |
| `fleet cloud options <provider>`            | none                                                                                                                         | Regions and sizes with the provider's current list prices                                     |
| `fleet cloud list`                          | none                                                                                                                         | Your cloud computers and what they cost                                                       |
| `fleet cloud create <name>`                 | `--provider <id>`, `--region <id>`, `--size <id>` (all required), `--acknowledge-price <cents>`, `--software <ids>`, `--yes` | Creates a cloud computer on your provider account; it bills until destroyed                   |
| `fleet cloud power <computer> <action>`     | `--yes`                                                                                                                      | `on` or `off`; the provider may still bill a computer that is off                             |
| `fleet cloud destroy <computer>`            | `--confirm-name <name>`, `--yes`                                                                                             | Destroys the machine and its disk at the provider, then its registration; job history is kept |
| `fleet cloud usage [computer]`              | none                                                                                                                         | Cost per hour now, this month and projected, as list-price estimates                          |
| `fleet cloud idle-policy <computer> <mode>` | `--after <1-72>` (default 3)                                                                                                 | `nothing`, `tell-me` or `power-off` after that many idle hours                                |

A virtual computer's name, like a cloud computer's, is 2 to 39 lower-case letters, digits and hyphens. `--system` takes one of `windows-11`, `windows-10`, `windows-server-2025`, `windows-server-2022`, `ubuntu-26.04`, `ubuntu-24.04`, `debian-13`, `fedora`, `alpine` or `arch`. The defaults are 4 CPUs, 8 GB of memory and, for Windows only, a 64 GB disk. `cloud create` needs `--acknowledge-price` set to the monthly price in cents that `fleet cloud options` printed; `--software` defaults to `docker,node,claude-code,codex`. See [Virtual Computers](../features/fleet-virtual-computers.md) and [Cloud Computers](../features/fleet-cloud-computers.md).

### Usage and Actions runners

| Command                                         | Arguments and options                                                                                                | What it does                                                                                         |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `fleet usage`                                   | `--days <1\|7\|30\|90>` (default 7), `--on <computer>`, `--model <model>`, `--csv`                                   | What the model work on your computers would cost at list price; `--csv` gives the same figures       |
| `fleet runners list`                            | `--on <computer>`                                                                                                    | The GitHub Actions runners on one computer, or on every computer you may see                         |
| `fleet runners jobs`                            | `--targets <list>`                                                                                                   | Queued and running jobs of the watched repositories and organisations, with why no runner takes them |
| `fleet runners install <computer>`              | `--repo <owner/name>` or `--org <login>`, `--count <1-16>` (default 1), `--names <list>`, `--labels <list>`, `--yes` | Installs runners for a repository or organisation your GitHub App covers                             |
| `fleet runners start <computer> <runner>`       | `--yes`                                                                                                              | Starts a runner                                                                                      |
| `fleet runners stop <computer> <runner>`        | `--yes`                                                                                                              | Stops a runner; a job in progress finishes                                                           |
| `fleet runners restart <computer> <runner>`     | `--yes`                                                                                                              | Restarts a runner's service                                                                          |
| `fleet runners reinstall <computer> <runner>`   | `--yes`                                                                                                              | Reinstalls a runner with GitHub's latest build                                                       |
| `fleet runners remove <computer> <runner>`      | `--confirm-name <name>`, `--yes`                                                                                     | Deregisters the runner at GitHub, uninstalls its service and deletes its folder                      |
| `fleet runners cancel-run <repository> <runId>` | `--run-number <n>`, `--yes`                                                                                          | Cancels a whole workflow run of one of your repositories                                             |

See [Fleet Usage](../features/fleet-usage.md) and [Actions Runners](../features/fleet-actions-runners.md).

## Shell completion (`completion`)

```bash
works completion bash > ~/.works-completion.bash && echo 'source ~/.works-completion.bash' >> ~/.bashrc
works completion zsh  > "${fpath[1]}/_works"
works completion fish > ~/.config/fish/completions/works.fish
```

Prints a completion script for `bash`, `zsh` or `fish`, built from the commands, aliases and options this CLI registers, so it never offers a command that does not exist. It completes `ever-works` as well as `works`; fish loads the file by its name, so save it a second time as `ever-works.fish` when you type the long name. It reads nothing from the platform and needs no session. Any other shell name prints an error and exits `2`.

## Knowledge Base (`kb`)

Drive a Work's [Knowledge Base](../features/knowledge-base.md), the curated, versioned corpus your agents read before they write, from the terminal. The group is mounted at the **top level** (`works kb ...`, not under `work`), and every subcommand takes the Work as its first argument: its short name or its id, both shown by `works work list`. The id is also in the address bar on `/works/:id`; the browser equivalent of this group is the KB workbench at `/works/:id/kb`.

| Command                       | Arguments                   | Options                                                            | Endpoint                                         |
| ----------------------------- | --------------------------- | ------------------------------------------------------------------ | ------------------------------------------------ |
| `kb list <work>`              | Work                        | `--class`, `--tag`, `--q`, `--limit` (`20`), `--offset` (`0`)      | `GET /api/works/:id/kb/documents`                |
| `kb get <work> <idOrPath>`    | Work, document UUID or path | `--json`                                                           | `GET /api/works/:id/kb/documents/:docIdOrPath`   |
| `kb create <work> <path>`     | Work, path of the document  | `--title`, `--file` (both required), `--class`, `--json`           | `POST /api/works/:id/kb/documents`               |
| `kb update <work> <document>` | Work, document UUID or path | `--file`, `--title`, `--class`, `--status`, `--based-on`, `--json` | `PATCH /api/works/:id/kb/documents/:docId`       |
| `kb upload <work> <filePath>` | Work, local file            | `--title`, `--class`                                               | `POST /api/works/:id/kb/uploads` (multipart)     |
| `kb lock <work> <idOrPath>`   | Work, document UUID or path | `--mode <mode>` (required)                                         | `POST /api/works/:id/kb/documents/:docId/lock`   |
| `kb unlock <work> <idOrPath>` | Work, document UUID or path | none                                                               | `POST /api/works/:id/kb/documents/:docId/unlock` |

**Example:**

```bash
WORK=recipes   # or the id: 5b2f8b1e-7c3a-4f0d-9a11-0f2c3d4e5f6a

works kb list $WORK --class brand --limit 50
works kb list $WORK --q "tone of voice"
works kb get $WORK brand/voice.md
works kb get $WORK brand/voice.md --json | jq '.tags'
works kb create $WORK brand/tone.md --title "Tone" --file ./tone.md
works kb update $WORK brand/tone.md --file ./tone.md
works kb upload $WORK ./brand-guide.md --class brand --title "Brand guide v3"
works kb lock $WORK legal/disclaimer.md --mode full
works kb unlock $WORK legal/disclaimer.md
```

### KB List

`kb list` prints a compact table (ID, class, status, lock marker, path and title, with the tag slugs on a second line) followed by the total and the pagination window that produced it.

`--class` is validated server-side against the document classes `brand`, `legal`, `seo`, `style`, `glossary`, `competitors`, `personas`, `research`, `output`, `freeform` and `decision`. Anything else comes back as a `400`; the command's `--help` gives `brand`, `research` and `decision` as examples. `--q` is a blended lexical and semantic search over titles and descriptions (200 characters maximum). `--limit` must be at least `1`: the CLI accepts `0`, but the API rejects it.

### KB Get

`kb get` accepts either a document UUID or its whole KB path as `kb list` prints it (for example `brand/voice.md`). It prints the title, ID, path, class, status, lock state, summary, tags and categories, then streams the raw markdown body to stdout; pipe it through `bat` or `glow` for highlighting. Add `--json` to emit the raw DTO instead, which is the shape to pipe into `jq`.

### KB Create

`kb create` writes a new document from a Markdown file, or from another command with `--file -`. The first folder of the path is its class. A path that is taken is refused with exit code `1`.

### KB Update

`kb update` changes the text, the title, the class or the status of a document, and only what you give. With `--based-on` it saves only when nobody changed the text since your last run. See the [MCP & CLI Reference](../kb/mcp-cli-reference.md#ever-works-kb-update-work-idorpath).

### KB Upload

`kb upload` posts one local file as multipart form data. The CLI infers the MIME type from the extension:

| Extension          | MIME type                                                                 |
| ------------------ | ------------------------------------------------------------------------- |
| `.md`, `.markdown` | `text/markdown`                                                           |
| `.txt`             | `text/plain`                                                              |
| `.json`            | `application/json`                                                        |
| `.html`, `.htm`    | `text/html`                                                               |
| `.pdf`             | `application/pdf`                                                         |
| `.docx`            | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `.xlsx`            | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`       |
| anything else      | `application/octet-stream`                                                |

`--title` overrides the resulting document's title and `--class` sets its target class (sent as `targetClass`). The server computes a SHA-256, deduplicates against existing uploads in the same Work, stores the bytes through the configured storage plugin, and then runs its built-in buffer extractor **inside the same request**: there is no queue to wait on. Uploads are capped at 200 MB by default (`KB_UPLOAD_MAX_BYTES` on the API).

The extractor converts the uploaded bytes to Markdown in-process, so office and web formats become real KB documents on the first call, not just stored originals:

| Uploaded MIME type                                                         | What the server does                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `text/markdown`, `text/x-markdown`, `application/x-markdown`, `text/plain` | Passed straight through as the document body                       |
| `text/html`, `application/xhtml+xml`                                       | Converted to Markdown with Turndown                                |
| `application/pdf`, `application/x-pdf`                                     | Text extracted with `pdf-parse`                                    |
| `.docx` (`…wordprocessingml.document`)                                     | Converted with `mammoth`, then to Markdown with Turndown           |
| `.xlsx` / `.xlsm` (`…spreadsheetml.sheet`, `…macroenabled.12`)             | Each sheet rendered as a Markdown table under its own `##` heading |
| `text/csv`, `text/tab-separated-values`, `text/tsv`                        | Parsed and rendered as one Markdown table                          |
| `.pptx` (`…presentationml.presentation`)                                   | One `## Slide N` section per slide, from the slide text            |
| Anything else                                                              | No route: the upload row is marked `extractionStatus: skipped`     |

Bodies are bounded: text passthrough (and HTML before conversion) is capped at 1 MiB and closed with a `<!-- truncated: original exceeded 1 MiB -->` marker, spreadsheets stop at 10,000 rows, and decks at 1,000 slides.

Two outcomes leave you without extracted text. A MIME with **no route** is marked `extractionStatus: skipped` with the reason on `extractionError`. A MIME whose route was selected but whose parse **failed** (a malformed PDF, a corrupt `.docx`) is marked `failed`; the bytes are already in storage, so `POST /api/works/:id/kb/uploads/:uploadId/retry-extraction` re-runs it. In both cases the platform still creates a **viewable stub document** when the original is one the workbench can render (PDF, `.docx`, `.xlsx`, or any `image/*`, `video/*` or `audio/*`), so the file stays reachable in the KB tree. Opaque types (`application/octet-stream`, `application/zip`, legacy `.doc`/`.xls`/`.ppt`, `application/json`) get no document at all, and that is when the CLI prints a `No KB document was created` warning.

:::caution The MIME the CLI guesses is the MIME the server routes on

`kb upload` sends exactly what the sniffing table above produces. `.json` goes as `application/json` and every unlisted extension as `application/octet-stream`; neither has an extractor route nor a viewer. So a `.csv`, `.pptx` or `.png` uploaded through the CLI is skipped with no document, even though the server converts or renders those formats when the real MIME arrives. Either convert the file to `.md`, `.html`, `.pdf`, `.docx` or `.xlsx` first, or post it to `POST /api/works/:id/kb/uploads` yourself with the correct part `Content-Type`.

:::

The command prints the upload ID, filename, MIME type, size, SHA-256 and extraction status, plus the created document's ID, path and title when there is one.

### KB Lock and Unlock

Locking freezes a document so agent runs stop rewriting it. `kb lock` and `kb unlock` accept a path as well as a UUID: the CLI resolves the path to an ID through the get-by-path route before issuing the mutation, because the lock endpoints are pinned to a UUID.

`--mode` takes the two modes the API accepts: `full` stops every write, and `additions-only` lets agent runs add to the document without changing what is there. Any other value is refused by the CLI before a request is sent. The workbench toggle at `/works/:id/kb` and the `kb.lock` MCP tool set the same two modes.

### How to load a Work's Knowledge Base from your machine

1. Sign in against the right platform: `works auth login --api-url https://api.ever.works`.
2. Copy the Work's UUID from the address bar on `/works/:id` and keep it in a shell variable.
3. Upload your source material one file at a time: `works kb upload $WORK ./brand-guide.md --class brand`.
4. Confirm what landed: `works kb list $WORK --class brand`. Markdown, plain text, `.html`, `.pdf`, `.docx` and `.xlsx` files all produce a document on the upload call itself. An upload with **no** document means the MIME the CLI guessed has no extractor route: a legacy `.doc`, a `.json`, or any extension outside the sniffing table, all of which arrive as `application/octet-stream` or `application/json`. Convert it to `.docx`, `.pdf` or markdown and upload it again.
5. Read one back to check the agents will see what you intended: `works kb get $WORK brand/voice`.
6. Freeze the wording you do not want rewritten: `works kb lock $WORK legal/disclaimer --mode full`.
7. Review the same corpus in the browser at `/works/:id/kb`, where the review queue lives at `/works/:id/kb/review`.

## Exit Codes

| Code  | When                                                                                                                                                                                                                                                                                                                                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | The command completed, or you answered no to a prompt. `work status` also exits `0` when you stop its polling with `Ctrl+C`: it traps `SIGINT` deliberately. With `--wait`, and for `work generate --wait`, that is `130`                                                                                                                                                                           |
| `1`   | The command failed: the CLI prints `An error occurred:` followed by the API's message, or `Network error` when `work register` cannot reach the API. Also a usage error caught by the argument parser, and a group run without a subcommand                                                                                                                                                         |
| `2`   | `work register`: no GitHub token, an `--api-url` that would leak the token over cleartext HTTP, or a `--webhook-url` that is not HTTPS. `fleet`, `task`, `agent`, `inbox`, `mission`, `idea`, `completion` and the `work` commands: a bad value the command checks itself, or a missing `--yes` or `--confirm-name`. Any command: an `--org` or `EVER_WORKS_SCOPE_SLUG` that cannot be a short name |
| `124` | `fleet`: a command timed out. `work deploy`, `work generate --wait` and `work status --wait`: the wait was longer than 30 minutes. `task run`, `agent run`, `agent follow` and `idea build` with `--timeout`: it went on longer                                                                                                                                                                     |

Running `works` with no arguments prints the help on stdout and exits `0`, like `works --help`. A group such as `works auth`, `works kb` or `works fleet` run without a subcommand prints its help on stderr and exits `1`. `works work` alone prints its own list of subcommands and exits `0`. An unknown command or option, a missing required option and conflicting options (`auth login --manual --ever-id`) also exit `1`.

When the API answers `401`, the HTTP client prints `Authentication failed. Please login again with "works auth login".` and exits `1` at once. On a `404` the shared error handler adds a resource-not-found hint that names the Work when the message mentions one. Argument validation failures (`--limit`, `--mode`) print their own message and exit `1`. Every interactive command routes its catch block through the same shared handler and then exits `1`, so a failure part-way through a prompt flow is reported the same way as a failed request.

## Related

- [CLI Overview](./index.md): installation, configuration and prerequisites
- [CLI Quickstart](../guides/cli-quickstart.md): the same commands as a walkthrough, from install to deploy
- [CLI Authentication Commands](./auth-commands.md): browser, manual and Ever ID login, credential storage
- [CLI Work Commands](./work-commands.md): every `work` subcommand in depth
- [CLI Plugin Commands](./plugin-commands.md): the interactive plugin and Work-plugin flows
- [CLI Generation Commands](./generation-commands.md): the generation and status pipeline
- [Fleet](../features/fleet.md): what the `fleet` group reaches, and the page of each family
- [Fleet Agent Tools](../features/fleet-agent-tools.md): the tool catalogue `fleet tools` prints
- [Knowledge Base](../features/knowledge-base.md): what the `kb` group writes into
- [Plugins](../features/plugins.md): account-level and Work-level plugin behaviour
- [Built-in Plugins](../plugin-system/built-in-plugins.md): which plugins are core and which are distributable
- [Zero-Friction Onboarding](../agent-services/zero-friction-onboarding.md): what `work register` triggers
- [Works Config Manifest](../features/works-config.md): the `.works/works.yml` file `work register` reads
- [MCP and CLI Knowledge Base Reference](../kb/mcp-cli-reference.md): the same KB surface from an MCP client
