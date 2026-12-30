---
id: work-commands
title: CLI Work Commands
sidebar_label: Work Commands
sidebar_position: 4
---

# CLI Work Commands

The `work` command group provides 15 subcommands for managing Works through the Ever Works CLI. These commands cover the full Work lifecycle: creation, content generation, deployment, and maintenance, plus `register`, which queues a Work from a GitHub repository in one call.

## Architecture

```
apps/cli/src/commands/work/
  index.ts                    # Commander work command group
  create.ts                   # Work creation, from questions or options
  list.ts                     # List Works with roles
  generate.ts                 # AI content generation flow
  update.ts                   # Update Work and repository
  items/                      # List, export and import the items of a Work
  submit-item.ts              # Submit an item to a Work
  remove-item.ts              # Remove an item from a Work
  regenerate-markdown.ts      # Regenerate readme markdown
  update-website.ts           # Update the website repository
  deploy.ts                   # Deploy website with state machine
  delete.ts                   # Delete a Work
  status.ts                   # Poll generation status
  plugins.ts                  # Manage work plugins
  register.ts                 # Register a repository that carries .works/works.yml
  works.ts                    # Load every Work, find one by short name or id
  open-work.ts                # Run a command on one Work, from a prompt or a script
  generation.ts               # Wait for the end of a generation
  generation-request.ts       # What a generation sends: options, answers, usual values
  generator-fields.ts         # Rules of the form of a pipeline, for questions and --field
  item-fields.ts              # Fields of an item, for questions, options and a file
  work-prompt.service.ts      # Shared Work selection and role checks
  generate-prompt.service.ts  # Generation-specific prompts
```

Every subcommand except `register` requires a stored session (via `requireAuth()`) and uses the shared API service to communicate with the backend. `register` authenticates with a GitHub token instead.

Running `works work` without a subcommand prints the list of subcommands and exits with code `0`.

Most subcommands start with the same Work picker (`Select a Work (type to search):`), which lists every Work you own or share with your role on each, plus a `Cancel` entry. Type a part of the name or the short name to narrow the list. Write commands then check your role: `owner`, `manager` or `editor` may continue; any other role prints `Your role: <role>. Required: editor or higher.` and stops. `delete` is owner-only.

## Use the commands from a script

`generate`, `submit-item`, `status`, `deploy`, `delete`, `update`, `update-website`, `regenerate-markdown`, `remove-item`, `items` and `plugins` take the Work as their first argument: its short name (the slug) or its id. `works work list` prints both. With the argument nobody has to pick a Work from the list.

```bash
works work deploy recipes --yes            # no question
works work status recipes --json           # one JSON object on standard output
works work remove-item recipes --item old-bakery --yes
```

A short name is unique per account, and a Work shared with you comes from another account. When two of your Works have the same short name, the command stops, names both ids, and you use the id.

| Option        | Commands                                                   | What it does                                                                                                                                               |
| ------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-y`, `--yes` | every command above except `status`, `create` and `import` | Skips the confirmation. `create`, `import`, `generate` and `submit-item` then ask nothing at all; the others still ask for a choice without a usual answer |
| `--json`      | every command above, `create`, `import` and `list`         | Prints one JSON object on standard output and asks nothing                                                                                                 |

With `--json` a success is `{ "ok": true, "data": ... }` and a refusal is `{ "ok": false, "error": { "code", "hint", "details" } }`, the same shape as the `fleet` commands. Progress goes to standard error.

Without a terminal, as in a nightly job, or with `--json`, a command never waits for an answer. When something is missing it stops with exit code `2` and names the option:

```text
⚠ Choose the team to deploy to with --team: design, marketing.
```

| Exit code | Meaning                                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `0`       | Done, or you left at a question                                                                                                          |
| `1`       | The action failed, the API refused it, the Work was not found, or your role does not allow it                                            |
| `2`       | Something is missing or wrong on the command line: the Work, an option, or `--yes`                                                       |
| `124`     | The wait was too long: `deploy` without a terminal, `generate --wait` and `status --wait` stop after 30 minutes, the work itself goes on |
| `130`     | You stopped `generate --wait` or `status --wait` with `Ctrl+C` before the end                                                            |

A nightly deployment:

```bash
#!/usr/bin/env bash
set -euo pipefail

website=$(works work deploy recipes --yes --json | jq -r '.data.website')
echo "Online at $website"
```

Ten small directories from a list, one name and one description per line, separated by a tab:

```bash
#!/usr/bin/env bash
set -euo pipefail

while IFS=$'\t' read -r name description; do
  work=$(works work create --name "$name" --description "$description" --json | jq -r '.data.id')
  works work generate "$work" --prompt "$description" --yes --wait --json
done < directories.tsv
```

A script gets every missing option in one answer, so it is corrected in one go:

```text
⚠ --prompt: Say what to generate, here or in a file with --prompt-file
  --field language=<value>: Language is required
```

## Commands

### `works work create`

Creates a Work from questions, from options, or from both: only what you leave out is asked. The questions:

1. **Provider discovery**: fetches git providers and deploy providers in parallel, then checks the connection of every git provider. It stops when no git provider is configured or none is enabled.
2. **Git provider selection**: prompts to select a git provider. Choosing one that is not connected prints a message pointing to the web app and stops.
3. **Deploy provider selection**: optional; skipped when the API lists no deploy providers.
4. **Work details**: prompts for the name, the URL slug and the description, then the owner: `Personal Account` (the default) or one of the organizations the git provider returns.
5. **Slug conflict handling**: if the slug already exists (`409`), offers to use an incremented slug, modify the slug by hand, or cancel.

| Option                   | What it answers                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `--name <name>`          | Display name, 2 to 100 characters. A script must give it                                         |
| `--slug <slug>`          | Short name. When nobody is asked, it is made from the name                                       |
| `--description <text>`   | 10 to 500 characters. A script must give it                                                      |
| `--git-provider <id>`    | Git provider. When nobody is asked, the connected one; needed when several are connected         |
| `--deploy-provider <id>` | Deploy provider. When nobody is asked, the usual one of your account                             |
| `--owner <login>`        | Your account at the git provider or one of its organizations. When nobody is asked, your account |

A slug that is taken ends a script with exit code `1` and names a free one to try. No second Work is created.

On success it prints the Work's name, slug, owner, description and address in the web application; with `--json` also its id. The Work is created with `POST /api/works`.

### `works work import`

Makes a Work from a repository you already have. The address is the only thing it needs:

```bash
works work import https://github.com/acme/tools-data
```

```text
Found:
  Repository: acme/tools-data (public)
  Kind: Data repository
  Items: 42
  Categories: 6
  New repositories: under paul

Its items, categories and tags are copied into new repositories. The repository itself does not change.
```

Then it asks for the name of the Work, with one made from the repository as the usual answer, and for a confirmation. Nothing is created before that. At the end it prints the id and the address of the new Work. A copy goes on in the background: follow it with `works work status <id>`.

| What is found                       | What happens                                                            |
| ----------------------------------- | ----------------------------------------------------------------------- |
| Data repository                     | Items, categories and tags are copied into new repositories             |
| List in a README                    | AI reads the list, adds to it and writes new repositories               |
| Work settings in `.works/works.yml` | AI generates a Work from the settings in the file                       |
| Only another README                 | You decide whether to read it as a list. With `--yes` the command stops |
| None of these                       | The command stops and says so                                           |

| Option                | What it does                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `--name <name>`       | Display name, 2 to 100 characters. Otherwise the name in `.works/works.yml`, or one made from the repository                               |
| `--link`              | Uses the data repository as it is: nothing is copied, and later changes go to that repository. You need write access to it                 |
| `--owner <login>`     | Your account at the git provider or one of its organizations, for the new repositories. Your account otherwise. Not together with `--link` |
| `--git-provider <id>` | Needed only when several git providers are connected and nobody is asked                                                                   |
| `-y`, `--yes`         | Asks nothing and imports what was found                                                                                                    |
| `--json`              | Prints `{ "id", "name", "sourceType", "status", "address", "organization" }`. `status` is `importing` or `linked`. Needs `--yes`           |

`--link` also takes the address of the README repository of a list: when a data repository with the same name lies beside it, that one is linked.

Unlike an import in the web application, the command does not offer the weekly run that brings in later changes of a list, and it never starts one.

More about each kind of import: [Work Import](../features/work-import.md).

### `works work list`

List the Works you own or that are shared with you (`GET /api/works?limit=<n>`).

| Option            | Default | Description                                                      |
| ----------------- | ------- | ---------------------------------------------------------------- |
| `--limit <limit>` | `20`    | Maximum results; a positive integer                              |
| `--search <text>` | none    | Only the Works with this text in name, short name or description |
| `--all`           | off     | Every Work, whatever the limit                                   |
| `--json`          | off     | `{ "total", "works": [...] }` in the envelope described above    |

A limit that is not a positive integer prints `--limit must be a positive integer` and exits with code `2`, before any request.

Each Work is printed with its name, your role, its slug, its id, its description and its website when it has one, followed by how many Works there are, how many of the shown ones are owned and how many are shared with you. With no Works, the command suggests `works work create`.

### `works work generate`

Full content generation flow with pipeline and provider selection.

**Steps:**

1. Select a Work (must have edit permission; generation must not already be in progress)
2. Verify that an enabled git provider is connected
3. Load the Work configuration and the generator form schema
4. **Pipeline selection**: choose a generation pipeline when the schema offers more than one; the schema is then fetched again for that pipeline
5. **Provider selection**: AI provider, search provider, screenshot provider and content extractor; a category with one option or none is skipped
6. **Required fields**: Work name (read-only) and generation prompt (10 to 5000 characters, pre-filled from the Work's initial prompt)
7. **Dynamic plugin fields**: pipeline-specific configuration fields from the schema
8. **Validation**: checks for unconfigured providers before going further
9. **Generation options** (Works generated before only): generation method (`CREATE_UPDATE` or `RECREATE`) and whether to update with a pull request
10. **Confirmation**: displays a summary and prompts for confirmation
11. **Start generation**: submits to the API and suggests using `work status` to monitor progress

For new Works, the generation method is `CREATE_UPDATE` without a pull request, and nothing is asked. The website repository creation method is never asked: the CLI sends the last run's value, or `CREATE_USING_TEMPLATE`. See [CLI Generation Commands](./generation-commands.md) for each step.

Every answer has an option, and what an option answers is not asked: `--prompt` or `--prompt-file`, `--method`, `--provider`, `--field`, `--pull-request` and `--wait`. See [Generate from a script](./generation-commands.md#generate-from-a-script).

### `works work update`

Update an existing Work and its repository with the saved settings, without choosing providers again (`POST /api/works/:id/update`). It asks for the generation method (`Create/Update (incremental)` by default, or `Recreate (full rebuild)`, which asks for one more confirmation) and `Update with pull request?` (default No), shows a summary, and asks `Proceed with update?`.

| Option              | What it does                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `--method <method>` | `create-update` or `recreate`. `recreate` deletes the existing items, `--yes` accepts that |
| `--pull-request`    | Update with a pull request                                                                 |

With `--yes`, or without a terminal, what you leave out takes the default of the question.

### `works work deploy`

Deploy the website for a Work. Implements a state machine with four states:

| State | Condition                                | Behavior                                                         |
| ----- | ---------------------------------------- | ---------------------------------------------------------------- |
| **A** | No deploy provider set                   | Prompt to select a provider, save it on the Work, then deploy    |
| **B** | Has provider, cannot deploy, shared Work | Show a message that the owner must configure the token           |
| **C** | Has provider, cannot deploy, owned Work  | Ask you to configure the token, and offer to switch the provider |
| **D** | Has provider, can deploy                 | Execute deployment                                               |

**Deployment execution (State D):**

1. Look up existing deployment
2. Fetch and select deployment team (if available)
3. Show deployment summary and confirm
4. Deploy via API (`POST /api/deploy/works/:id`)
5. Poll the Work every 5 seconds until a terminal state (`READY`, `ERROR`, `CANCELED`, `TIMEOUT`). At a terminal the CLI sets no time limit of its own; without one it stops watching after 30 minutes
6. Display the final website URL. A deployment that did not reach `READY` ends the command with exit code `1`

| Option            | What it does                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `--provider <id>` | Deploy provider to use, instead of the question in states A and C. The Work keeps it                  |
| `--team <slug>`   | Team of the deploy provider. Without a terminal it is only needed when the provider has several teams |

The Work must have content generated before deploying. See [Deploy Website](./generation-commands.md#deploy-website).

### `works work status`

Monitor Work generation status in real time.

- Polls the API every 5 seconds and stops after 30 minutes with `Status check timed out after 30 minutes`
- Shows dynamic step progress, items processed count, and elapsed time
- Terminal states: `GENERATED` (success), `ERROR`, `CANCELLED`; when no generation is running it prints `No active generation detected.`
- `Ctrl+C` stops it with `Status check cancelled by user.` and exit code `0`, or `130` with `--wait`, because the end is then unknown
- One or two status requests in a row that fail do not end it: the generation goes on in the meantime
- Prints a Work summary on completion (name, generation status, deploy provider, deployment state, website URL)
- `--json` prints the state as it is now, without waiting
- `--wait` ends with exit code `1` when the generation failed or was cancelled, and makes `--json` wait for the end

### `works work items`

Lists the items of a Work, writes them to a file and brings a file back in. The file has the same columns as in the app: [CSV & Excel Item Import / Export](../features/item-import-export.md#the-column-contract).

#### `works work items list`

```bash
works work items list products
works work items list products --search lamp --category Lighting
works work items list products --all --json | jq -r '.data.items[].source_url'
```

| Option              | Default | Description                                                                            |
| ------------------- | ------- | -------------------------------------------------------------------------------------- |
| `--search <text>`   | none    | Only the items with this text in name, short name or description                       |
| `--category <name>` | none    | Only the items of this category, by its name or its id: `Food & Drink` or `food-drink` |
| `--limit <limit>`   | `20`    | Maximum results; a positive integer                                                    |
| `--all`             | off     | Every item, whatever the limit                                                         |
| `--json`            | off     | `{ "id", "slug", "total", "items": [...] }`, each item with its fields                 |

`total` counts every item that matches, also when fewer are shown.

#### `works work items export`

```bash
works work items export products > products.csv
works work items export products --output products.xlsx
```

| Option                | Description                                                                     |
| --------------------- | ------------------------------------------------------------------------------- |
| `-o, --output <file>` | File to write. Without it the items, and nothing else, go to standard output    |
| `--format <format>`   | `csv` or `xlsx`. Without it the ending of the file decides, and otherwise `csv` |
| `--force`             | Write over a file that exists. Without it the file stays and the exit code is 2 |
| `--json`              | Needs `--output`; prints `{ "id", "slug", "format", "file", "bytes" }`          |

Everybody who can open the Work can export its items.

#### `works work items import`

```bash
works work items import products --file products.csv
```

The API checks the file first and writes nothing: the command shows how many rows are new, already there and refused, and which columns are not read. Then it asks `Import 12 row(s)?` and imports the rows that are accepted. It needs the editor role.

| Option              | Description                                                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--file <path>`     | CSV or Excel file (`.csv`, `.xlsx`), 10 MB at most                                                                                                         |
| `--update-existing` | Change the items the Work has already. A field without a column stays, an empty cell takes its value away. Without the option these items stay as they are |
| `--check`           | Only the check: say what would happen, import nothing, ask nothing                                                                                         |
| `--yes`             | Import without the question                                                                                                                                |
| `--json`            | Prints the counts, the refused rows with their reasons and the address of the pull request                                                                 |

The exit code is `0` only when every row was accepted. A refused row does not keep the others away: they are imported, the command names each refused row with its reason and ends with `1`. Rows are counted from 1 without the header. A row the Work has already is accepted, so a nightly run of the same file ends with `0`:

```bash
#!/usr/bin/env bash
set -euo pipefail

works work items import products --file /data/products.csv --update-existing --yes --json > import.json
```

Unless [`autoapproval`](../features/item-import-export.md#what-confirm-import-actually-does) is on for the Work, the items wait in a pull request, and until it is merged they are not in the Work. Merge it before the next run, because that run would open a second pull request with the same items.

Export and import are off in a new Work. The command then says so and names the switch: Settings, **Item Import & Export**.

### `works work submit-item`

Submit a new item to an existing Work (`POST /api/works/:id/submit-item`). It asks for the item URL, name, description and category (all required), in a store for the price (optional), then tags, brand, brand logo URL and image URLs (optional, comma-separated where several are allowed) and `Mark as featured?`, shows a summary, and asks `Submit this item?`. A new item never replaces another one; with `--replace-existing` it writes over the item that already has the slug, for example to correct its source URL. Tags, a brand and images that you do not enter stay as they are, and so does the article.

In a blog, a website or a knowledge base the URL is optional: an item without one is a page of the Work's own site. Every other kind of Work needs it, and only a store takes a price. A command that breaks one of the two ends with exit code `2` and says which.

Each answer has an option: `--url`, `--name`, `--description`, `--category`, `--price`, `--tags`, `--brand`, `--brand-logo-url`, `--images` and `--featured`. Tags and images are separated by commas.

```bash
works work submit-item recipes --name "Pasta al pomodoro" --url https://example.com/pasta \
  --description "Ready in 20 minutes" --category Dinner --tags "easy, vegetarian" --yes
```

```bash
works work submit-item notes --name "We moved" --description "Our new office" --category News --yes
works work submit-item mugs --name "Blue mug" --url https://example.com/mug \
  --description "Holds 300 ml" --category Mugs --price '$24.00' --yes
```

`--file items.json` submits several items, one after the other. The file is a JSON list; an item takes the fields `name`, `url`, `description`, `category` or `categories`, `price`, `tags`, `brand`, `brand_logo_url`, `images`, `featured`, `order`, `slug` and `markdown` (the article).

```json
[
	{
		"name": "Pasta al pomodoro",
		"url": "https://example.com/pasta",
		"description": "Ready in 20 minutes",
		"category": "Dinner",
		"tags": ["easy", "vegetarian"]
	}
]
```

The whole file is checked first: one wrong item stops the command with exit code `2` before anything is sent. When the API refuses an item, the others are still submitted; the command then names the refused ones and ends with exit code `1`. You can run the same file again: an item with the same name and address is written again, not added twice.

### `works work remove-item`

Remove an item from a Work (`POST /api/works/:id/remove-item`). It asks for the item slug and an optional reason, then `Are you sure you want to remove this item?`. In a script, name the item with `--item <slug>` and give the reason with `--reason <text>`.

### `works work regenerate-markdown`

Regenerate the readme markdown file for a Work (`POST /api/works/:id/regenerate-markdown`). See [Regenerate Markdown](./generation-commands.md#regenerate-markdown).

### `works work update-website`

Update the website repository for a Work without running a full generation (`POST /api/works/:id/update-website`). See [Update Website](./generation-commands.md#update-website).

### `works work delete`

Delete a Work (`POST /api/works/:id/delete`). Only the Work owner can delete it; any other role prints `Only the Work owner can delete a Work.`

The command asks whether to delete the data, markdown and website repositories (each default No, each with its full name when the API answers it), whether to force the delete, and for an optional reason. It then shows a summary, asks you to type the Work's slug, and asks `Are you absolutely sure you want to delete this Work?` (default No).

When the data and the README are in one repository, as on Ever Works Git storage, the command asks about it once and names it. "No" keeps it.

In a script, `--yes` replaces every question, but only when the Work is named on the command line: `works work delete recipes --yes`. Every repository stays unless you add `--delete-data-repository`, `--delete-markdown-repository` or `--delete-website-repository`. `--force` skips the safety checks of the API and `--reason <text>` gives the reason. When one repository holds both the data and the README, use `--delete-data-repository`.

At the end the command lists the repositories the API deleted, the ones it kept with the reason, and the ones you did not choose, which you may want to delete by hand.

### `works work plugins`

Manage plugins configured for a specific Work. See [Work Plugin Management](./plugin-commands.md#work-plugin-management).

| Option                | What it does                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `--enable <plugin>`   | Enable the plugin with this id for the Work                                              |
| `--capability <name>` | With `--enable`: what the plugin does for the Work. Needed when it can do several things |
| `--disable <plugin>`  | Disable the plugin for the Work, after a confirmation or with `--yes`                    |

With `--json`, or without a terminal, the command lists the plugins with their ids. It never prints their settings, which can hold keys: those are set in the menu or in the dashboard.

### `works work register`

Register a GitHub repository that carries a `.works/works.yml` manifest and queue a Work from it, creating an account if needed. It asks no question, and it is the only `work` subcommand that needs no `auth login`. Options, exit codes and the request it sends are in the [CLI Command Reference](./commands.md#register).

## Shared Services

### WorkPromptService

`apps/cli/src/commands/work/work-prompt.service.ts` extends the shared `WorkPromptService` of `@ever-works/cli-shared`, and only replaces `promptWorkSelection()` so that it reads every Work from the API and can be searched. Prompts it provides:

- `promptWorkSelection()`: a searchable list of every Work with role indicators; returns the selected Work with role and ownership info
- `promptGitProviderSelection()`: choose from available git providers
- `promptDeployProviderSelection()`: choose from available deploy providers
- `promptWorkCreation()`: collect name, slug, description, and owner or organization
- `promptSlugConflictResolution()`: handle slug conflicts with a suggested alternative
- `formatSelectedWork()`: format Work display with role badge

The same file exports `canEdit(role)` (`owner`, `manager` or `editor`) and `canDelete(role)` (`owner` only).

### GeneratePromptService

Provides generation-specific prompts:

- `promptPipelineSelection()`: select a generation pipeline from available options
- `promptIndividualProviders()`: select providers per category based on schema
- `promptRequiredFields()`: collect name and prompt
- `promptDynamicFields()`: collect plugin-specific configuration from schema
- `promptGenerationOptions()`: choose generation method and pull request option
- `displayGenerationSummary()`: print a formatted summary of all generation parameters
