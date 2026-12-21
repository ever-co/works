---
id: commands
title: CLI Commands
sidebar_label: Commands
sidebar_position: 2
description: Every command group in the ever-works CLI: auth, work (including register and per-Work plugins), the account-level plugins group, fleet for your computers, completion, and the kb Knowledge Base group, with their options and exit codes.
---

# CLI Command Reference

This page lists all available commands in the Ever Works CLI.

The binary is `ever-works` (npm package `ever-works-cli`). Six command groups are registered in `apps/cli/src/main.ts`:

| Group        | Entry point                               | What it covers                                                                     |
| ------------ | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `auth`       | `ever-works auth …`                       | Browser, manual or Ever ID login, session status, logout                           |
| `work`       | `ever-works work …`                       | The Work lifecycle, plus per-Work plugin management and repository registration    |
| `plugins`    | `ever-works plugins …`                    | Account-level plugin enable and configure, distribution and Agent Plugins commands |
| `fleet`      | `ever-works fleet …`                      | Your computers: sessions, commands, checkouts, machines, schedules, runners, costs |
| `completion` | `ever-works completion <bash\|zsh\|fish>` | A shell completion script for the whole command tree                               |
| `kb`         | `ever-works kb …`                         | Knowledge Base documents on a Work: list, read, upload, lock, unlock               |

Every command that talks to the API uses the session stored by `ever-works auth login`, and every such request is sent to `<api-url>/api`: the HTTP client appends `/api` to the stored API URL when it is missing (`apps/cli/src/services/http-client.ts`). The commands that need no session are `auth login`, `auth logout`, `auth status`, `work register` (it uses a GitHub token), `fleet tools` and `completion`. Dashboard routes referenced below are written without the locale prefix: the address bar shows `/en/works/:id/kb`, this page says `/works/:id/kb`.

## Authentication (`auth`)

Manage your session with the Ever Works Platform.

### Login

Log in to the platform. Supports browser-based OAuth (the default), manual token entry, and an Ever ID code shown in the terminal.

```bash
ever-works auth login [options]
```

**Options:**

- `--api-url <url>`: The API URL to connect to. The default is the `API_URL` compiled into the build; the source default is `http://localhost:3100`.
- `--manual`: Skip the browser and enter a session token or API key at a prompt.
- `--ever-id`: Sign in with Ever ID using a code shown in the terminal. It cannot be combined with `--manual`.

**Example:**

```bash
# Standard login (opens browser)
ever-works auth login

# Login to a remote production server
ever-works auth login --api-url https://api.ever.works

# Paste a token at a prompt (a machine without a browser)
ever-works auth login --manual

# Approve a code at Ever ID from any device
ever-works auth login --ever-id
```

`--manual` asks for the API URL and the token at a prompt. See [CLI Authentication Commands](./auth-commands.md) for each flow.

### Logout

Log out of the current session and remove stored credentials.

```bash
ever-works auth logout
```

### Status

Check the current authentication status and see who is logged in. It also checks the token against the API.

```bash
ever-works auth status
```

## Work Management (`work`)

Create, manage, and generate content for your works. Running `ever-works work` without a subcommand prints the list of subcommands.

### Create

Create a new work project. This command is interactive.

```bash
ever-works work create
```

**What it does:**

1. Loads the git and deploy providers and checks which git providers are connected.
2. Asks for the git provider, then the deploy provider when the API lists one.
3. Asks for the name, URL slug and description, then the owner: your personal account or an organization of the git provider.
4. Creates the work (`POST /api/works`). When the slug is taken, it offers an incremented slug, a slug you type, or cancel.

### List

List the works you own or that are shared with you.

```bash
ever-works work list [--limit <limit>]
```

`--limit` defaults to `20` and must be a positive integer.

### Generate

Start the AI content generation pipeline for a work. This is the core command to populate your work with data.

```bash
ever-works work generate
```

**Interactive Flow:**

1. Select a work from the list; you need the `editor` role or higher, and no generation may be running.
2. Pick the pipeline (when there is more than one) and the providers for each category.
3. Enter the generation prompt and any fields the pipeline defines.
4. For a work generated before, choose the generation method and whether to update with a pull request.
5. Confirm the summary; the generation pipeline starts on the server.

Use `work status` to track progress. See [CLI Generation Commands](./generation-commands.md#generate-content).

### Status

Check the status of a work, including the current state of any running generation pipeline. It polls every 5 seconds for up to 30 minutes.

```bash
ever-works work status
```

### Update

Update a work with its saved settings and synchronize changes with its repository. It asks for the generation method and whether to use a pull request.

```bash
ever-works work update
```

### Update Website

Sync the data repository's content into the work's website repository, without deploying it.

```bash
ever-works work update-website
```

### Deploy

Trigger a deployment of the work's website to its deploy provider, choosing one first when the work has none.

```bash
ever-works work deploy
```

### Submit Item

Manually submit a single item to a work.

```bash
ever-works work submit-item
```

### Remove Item

Remove an item from a work, by its slug.

```bash
ever-works work remove-item
```

### Regenerate Markdown

Regenerate the `README.md` file for a work based on the latest data.

```bash
ever-works work regenerate-markdown
```

### Delete

Delete a work. Only the work owner can do it. The command asks which of the data, markdown and website repositories to delete as well (none by default) and asks you to type the work's slug.

```bash
ever-works work delete
```

### Plugins (per work)

Manage which plugins a single work runs, and with which settings.

```bash
ever-works work plugins
```

This is the terminal counterpart of the **Plugins** tab at `/works/:id/plugins`. The flow is fully interactive:

1. Select a work from the prompt (works shared with you are included, with their role badge).
2. If your role on the work is below **editor**, the command stops with `You do not have permission to perform this action.` followed by `Your role: <role>. Required: editor or higher.`
3. The CLI prints **Active Providers**, the capability to plugin map currently resolved for that work (for example `search → brave-search`).
4. Each plugin is listed with a filled dot when it is enabled for the work, a hollow dot when it is not, and its active capabilities in brackets.
5. Select a plugin to act on it.

**Actions:**

| Action                    | Offered when                                                              | What it does                                                                                            |
| ------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `Enable for work`         | The plugin is not a system plugin and is not yet enabled for the work     | Enables it; if the plugin declares more than one capability, first asks which capability becomes active |
| `Disable for work`        | The plugin is not a system plugin and is enabled for the work             | Asks for confirmation, then disables it for this work only                                              |
| `Set active capability`   | The plugin declares more than one capability                              | Switches which capability this plugin serves for the work; the current one is marked `(current)`        |
| `Configure work settings` | The plugin is enabled for the work and has visible `global`/`work` fields | Prompts for work-level settings, showing the inherited user-level value of each field                   |

Each settings prompt offers the inherited value as its default, so pressing Enter saves it as a work value. To clear a field and inherit again, press Backspace on the empty line, then Enter. Secret fields are masked at the prompt and stored as secret settings. While a plugin is disabled for the work, the settings entry reads `Configure work settings (enable plugin first)` and does nothing. See [Settings Inheritance](./plugin-commands.md#settings-inheritance).

### Register

Register a GitHub repository that carries a [`.works/works.yml`](../agent-services/works-yml-schema.md) manifest, creating an account if one does not exist yet, and queue the work. This is the CLI front door to [zero-friction onboarding](../agent-services/zero-friction-onboarding.md), and the only non-interactive way to go from a repository to a queued work in one call.

```bash
ever-works work register --repo <https-github-url> [options]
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

ever-works work register \
  --repo https://github.com/acme/awesome-observability \
  --email ops@acme.example \
  --subdomain awesome-observability \
  --idempotency-key 8f5c1c3e-2f0e-4f36-9a1e-0f9a1d9d4c11
```

**What it does:**

1. Resolves the GitHub token from `--github-token` or `$GITHUB_TOKEN` and exits `2` if there is none.
2. Validates the resolved API URL: the token is never sent over cleartext `http://` to anything but a loopback host, and such a URL exits `2`.
3. Sends `POST <api-url>/api/register-work` with the token in the `X-GitHub-Token` header and `repo`, `email`, `agentId`, `webhookUrl` and `subdomain` in the body.
4. On success prints **Onboarding ID**, **Work ID**, **Status**, **Subdomain** and **Status URL**, plus any warnings, and exits `0`.
5. On rejection prints the server's `code`, `message` and any per-field errors, and exits `1`.

Poll the printed status URL (`GET /api/register-work/:id`, same `X-GitHub-Token` header) to follow the build, or pass `--webhook-url` and let the platform call you.

A failure at the transport layer (DNS, TLS, a refused connection) never reaches step 5: the command prints `Network error` plus the underlying message and returns without setting an exit code, so the process still ends at `0`. See [Exit Codes](#exit-codes).

Unlike every other `work` command, `work register` authenticates with a **GitHub token** rather than your CLI session, and defaults to the hosted API instead of the URL compiled into the build, so it works on a fresh machine that has never run `ever-works auth login`.

## Plugin Management (`plugins`)

Browse, enable and configure the plugins available to your account. The dashboard equivalents are `/settings/plugins` and `/settings/plugins/:category`.

```bash
ever-works plugins [options]
```

**Options:**

- `-c, --category <category>`: Only load plugins in one category (for example `search`, `ai-provider`, `deployment`).

**Interactive flow:**

1. Plugins are grouped by category in a type-ahead search list; a filled dot marks enabled, a hollow dot disabled.
2. Selecting one prints its ID, version, category, status (`System`, `Enabled` or `Disabled`), description, capabilities and settings-field count.
3. **Enable** prompts for any required settings you have not filled yet, then asks `Auto-enable for all works?`.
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
ever-works plugins catalog
ever-works plugins install notion-extractor --version 1.2.0
ever-works plugins install-status notion-extractor
ever-works plugins uninstall notion-extractor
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

:::caution The dynamic and Agent Plugins subcommands are not usable from the CLI yet

They are registered and appear in `ever-works plugins --help`, but their handlers call raw `get`/`post`/`delete` verbs on the CLI's API service, which exposes only typed per-endpoint methods (`apps/cli/src/services/api.service.ts`). Each one therefore prints `An error occurred:` with an `is not a function` message before a request leaves your machine, and exits `1`. The same holds for the four `plugins agent-plugins` subcommands below. Until that wiring lands, call the REST endpoints directly, or manage plugins from `/settings/plugins`.

:::

### How to install a distributable plugin

1. Confirm the platform runs in dynamic mode: `PLUGIN_DISTRIBUTION_MODE=dynamic` on the API. In bundled mode there is nothing to install and the catalog comes back empty.
2. Add the plugin to the allowlist at `/admin/plugins/allowlist`, otherwise the install is refused with `409`.
3. List what is installable: `GET /api/plugins/catalog`.
4. Install it: `POST /api/plugins/notion-extractor/install`, optionally with a `{"version": "1.2.0", "integrity": "sha512-...", "source": "npm"}` body.
5. Check the lifecycle row: `GET /api/plugins/notion-extractor/install-status`, and wait for `installState: "installed"`; read `installError` when it is `error`.
6. Enable the plugin for your account at `/settings/plugins`, then for a work with `ever-works work plugins` or the **Plugins** tab at `/works/:id/plugins`.

### Agent Plugins subcommands

`ever-works plugins agent-plugins` inspects packages in the open Agent Plugins format (skills and MCP servers). See [Agent Plugins](../features/agent-plugins.md).

| Command                            | Options                                 | What it does                                                                 |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| `plugins agent-plugins list`       | `-s, --search <text>`                   | Lists installed packages, filtered by package name or skill                  |
| `plugins agent-plugins findings`   | none                                    | Shows every validation finding across installed packages                     |
| `plugins agent-plugins catalog`    | `-s, --search <text>`                   | Shows the skills these packages contribute to the catalog                    |
| `plugins agent-plugins descriptor` | `-o, --output <dir>`, `-u, --url <url>` | Writes the Ever Works MCP server as a package, `./ever-works-mcp` by default |

They are affected by the same problem as the distribution subcommands above. See [Agent Plugins Subcommands](./plugin-commands.md#agent-plugins-subcommands).

## Knowledge Base (`kb`)

Drive a work's [Knowledge Base](../features/knowledge-base.md), the curated, versioned corpus your agents read before they write, from the terminal. The group is mounted at the **top level** (`ever-works kb ...`, not under `work`), and every subcommand takes the work's UUID as its first argument. Copy that UUID from the address bar on `/works/:id`; the browser equivalent of this group is the KB workbench at `/works/:id/kb`.

| Command                         | Arguments                        | Options                                                       | Endpoint                                         |
| ------------------------------- | -------------------------------- | ------------------------------------------------------------- | ------------------------------------------------ |
| `kb list <workId>`              | Work UUID                        | `--class`, `--tag`, `--q`, `--limit` (`20`), `--offset` (`0`) | `GET /api/works/:id/kb/documents`                |
| `kb get <workId> <idOrPath>`    | Work UUID, document UUID or path | `--json`                                                      | `GET /api/works/:id/kb/documents/:docIdOrPath`   |
| `kb upload <workId> <filePath>` | Work UUID, local file            | `--title`, `--class`                                          | `POST /api/works/:id/kb/uploads` (multipart)     |
| `kb lock <workId> <idOrPath>`   | Work UUID, document UUID or path | `--mode <mode>` (required)                                    | `POST /api/works/:id/kb/documents/:docId/lock`   |
| `kb unlock <workId> <idOrPath>` | Work UUID, document UUID or path | none                                                          | `POST /api/works/:id/kb/documents/:docId/unlock` |

**Example:**

```bash
WORK=5b2f8b1e-7c3a-4f0d-9a11-0f2c3d4e5f6a

ever-works kb list $WORK --class brand --limit 50
ever-works kb list $WORK --q "tone of voice"
ever-works kb get $WORK brand/voice
ever-works kb get $WORK brand/voice --json | jq '.tags'
ever-works kb upload $WORK ./brand-guide.md --class brand --title "Brand guide v3"
ever-works kb lock $WORK legal/disclaimer --mode full
ever-works kb unlock $WORK legal/disclaimer
```

### KB List

`kb list` prints a compact table (ID, class, status, lock marker, path and title, with the tag slugs on a second line) followed by the total and the pagination window that produced it.

`--class` is validated server-side against the document classes `brand`, `legal`, `seo`, `style`, `glossary`, `competitors`, `personas`, `research`, `output`, `freeform` and `decision`. Anything else comes back as a `400`, including the `note`, `runbook` and `brief` examples printed in the command's own `--help` text. `--q` is a blended lexical and semantic search over titles and descriptions (200 characters maximum). `--limit` must be at least `1`: the CLI accepts `0`, but the API rejects it.

### KB Get

`kb get` accepts either a document UUID or its slash-separated KB path (for example `brand/voice`); path segments are escaped individually so the slashes survive the round trip. It prints the title, ID, path, class, status, lock state, summary, tags and categories, then streams the raw markdown body to stdout; pipe it through `bat` or `glow` for highlighting. Add `--json` to emit the raw DTO instead, which is the shape to pipe into `jq`.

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

`--title` overrides the resulting document's title and `--class` sets its target class (sent as `targetClass`). The server computes a SHA-256, deduplicates against existing uploads in the same work, stores the bytes through the configured storage plugin, and then runs its built-in buffer extractor **inside the same request**: there is no queue to wait on. Uploads are capped at 200 MB by default (`KB_UPLOAD_MAX_BYTES` on the API).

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

:::note Lock modes differ by surface

The API accepts exactly two modes, `full` and `additions-only`. The CLI's own validator accepts `full` and `content`, so `ever-works kb lock ... --mode full` is the combination that works end to end today. For an additions-only lock, use the workbench toggle at `/works/:id/kb`, the `kb.lock` MCP tool, or `POST /api/works/:id/kb/documents/:docId/lock` directly.

:::

### How to load a work's Knowledge Base from your machine

1. Sign in against the right platform: `ever-works auth login --api-url https://api.ever.works`.
2. Copy the work's UUID from the address bar on `/works/:id` and keep it in a shell variable.
3. Upload your source material one file at a time: `ever-works kb upload $WORK ./brand-guide.md --class brand`.
4. Confirm what landed: `ever-works kb list $WORK --class brand`. Markdown, plain text, `.html`, `.pdf`, `.docx` and `.xlsx` files all produce a document on the upload call itself. An upload with **no** document means the MIME the CLI guessed has no extractor route: a legacy `.doc`, a `.json`, or any extension outside the sniffing table, all of which arrive as `application/octet-stream` or `application/json`. Convert it to `.docx`, `.pdf` or markdown and upload it again.
5. Read one back to check the agents will see what you intended: `ever-works kb get $WORK brand/voice`.
6. Freeze the wording you do not want rewritten: `ever-works kb lock $WORK legal/disclaimer --mode full`.
7. Review the same corpus in the browser at `/works/:id/kb`, where the review queue lives at `/works/:id/kb/review`.

## Exit Codes

| Code  | When                                                                                                                                                                                                                               |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | The command completed, or you answered no to a prompt. `work status` also exits `0` when you stop its polling with `Ctrl+C`: it traps `SIGINT` deliberately                                                                        |
| `1`   | The command failed: the CLI prints `An error occurred:` followed by the API's message. Also a usage error caught by the argument parser, and a group run without a subcommand                                                      |
| `2`   | `work register`: no GitHub token, an `--api-url` that would leak the token over cleartext HTTP, or a `--webhook-url` that is not HTTPS. `fleet` and `completion`: a bad value the command checks itself, or a missing confirmation |
| `124` | `fleet`: a command timed out                                                                                                                                                                                                       |

Running `ever-works` or a group such as `ever-works auth`, `ever-works kb` or `ever-works fleet` without a subcommand prints its help on stderr and exits `1`; `ever-works --help` prints it on stdout and exits `0`. `ever-works work` alone prints its own list of subcommands and exits `0`. An unknown command or option, a missing required option and conflicting options (`auth login --manual --ever-id`) also exit `1`.

When the API answers `401`, the HTTP client prints `Authentication failed. Please login again with "ever-works auth login".` and exits `1` at once. On a `404` the shared error handler adds a resource-not-found hint that names the work when the message mentions one. Argument validation failures (`--limit`, `--mode`) print their own message and exit `1`. Every interactive command routes its catch block through the same shared handler and then exits `1`, so a failure part-way through a prompt flow is reported the same way as a failed request.

:::note `work register` can fail without a non-zero exit

A transport-level failure (DNS, TLS, a refused connection) happens before any HTTP response arrives, so `work register` prints `Network error` followed by the underlying message and then returns **without** setting an exit code, leaving the process at `0`. Only an HTTP-level rejection exits `1`. Scripts that gate on this command should look for the printed **Onboarding ID**, or poll the status URL, rather than trusting `$?` on its own.

:::

## Related

- [CLI Overview](./index.md): installation, configuration and prerequisites
- [CLI Quickstart](../guides/cli-quickstart.md): the same commands as a walkthrough, from install to deploy
- [CLI Authentication Commands](./auth-commands.md): browser, manual and Ever ID login, credential storage
- [CLI Work Commands](./work-commands.md): every `work` subcommand in depth
- [CLI Plugin Commands](./plugin-commands.md): the interactive plugin and work-plugin flows
- [CLI Generation Commands](./generation-commands.md): the generation and status pipeline
- [Fleet](../features/fleet.md): what the `fleet` group reaches, and the page of each family
- [Fleet Agent Tools](../features/fleet-agent-tools.md): the tool catalogue `fleet tools` prints
- [Knowledge Base](../features/knowledge-base.md): what the `kb` group writes into
- [Plugins](../features/plugins.md): account-level and work-level plugin behaviour
- [Built-in Plugins](../plugin-system/built-in-plugins.md): which plugins are core and which are distributable
- [Zero-Friction Onboarding](../agent-services/zero-friction-onboarding.md): what `work register` triggers
- [Works Config Manifest](../features/works-config.md): the `.works/works.yml` file `work register` reads
- [MCP and CLI Knowledge Base Reference](../kb/mcp-cli-reference.md): the same KB surface from an MCP client
