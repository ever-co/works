---
id: data-management
title: Data Management (Export / Import / GitHub Sync)
sidebar_label: Data Management
sidebar_position: 11
---

# Data Management

Data Management lets you export your entire account configuration, import it into another instance, and optionally keep a live backup synced to a private GitHub repository. This covers works (including items, comparisons, site config, schedules, and advanced prompts), user plugins, and profile data, and your Agents, Skills and Tasks when you choose them.

:::tip When to use this
Use data management to migrate between Ever Works instances, create backups of your configuration, or share work setups across environments (staging, production).
:::

:::note Two surfaces, two jobs
This page describes the **JSON export, import and GitHub sync** — a small, hand-editable,
diffable file, and the right tool for moving a couple of Works between environments or keeping
your configuration in your own repository.

If you want a complete, dated archive of an entire workspace — every section, with a manifest
that states what is inside, what was trimmed and what a restore could put back — see
[Workspace Backup](./workspace-backup.md). Both surfaces are supported and neither replaces the
other.
:::

## Prerequisites

- A registered Ever Works account
- For GitHub Sync: a connected GitHub account via Git Providers settings

## Overview

The data management system has three parts:

| Feature         | Description                                                                  |
| --------------- | ---------------------------------------------------------------------------- |
| **Export**      | Download a JSON file containing your account data                            |
| **Import**      | Upload a previously exported JSON file to restore or migrate data            |
| **GitHub Sync** | Push/pull configuration to a private GitHub repository for continuous backup |

All three are accessible from **Settings > Data** in the web dashboard. **Settings > Danger Zone** links there too,
so you can keep a copy of your data before you delete your account.

## Export

### What Gets Exported

The export produces a versioned JSON file (v1, or v2 when Agents, Skills or Tasks are included) containing:

| Data                              | Details                                                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Profile**                       | Username, email, avatar, onboarding answers, digest and notification preferences                                                        |
| **Works**                         | Name, slug, description, git/deploy provider, settings                                                                                  |
| **Work Items**                    | Full item data from the data repository (YAML), including markdown                                                                      |
| **Categories, Tags, Collections** | Taxonomy data from the data repository                                                                                                  |
| **Comparisons**                   | Comparison data with dimensions, scores, and markdown content                                                                           |
| **Site Config**                   | Per-work website configuration                                                                                                          |
| **Markdown Templates**            | Header and footer markdown templates                                                                                                    |
| **Schedules**                     | Update cadence, status, billing mode, failure thresholds                                                                                |
| **Advanced Prompts**              | Custom AI prompt overrides for each pipeline step                                                                                       |
| **Members**                       | Work member user IDs and roles                                                                                                          |
| **Custom Domains**                | Domain name, environment, verification status                                                                                           |
| **User Plugins**                  | Plugin ID, enabled state, settings                                                                                                      |
| **Work Plugins**                  | Per-work plugin configuration, capability, priority                                                                                     |
| **Agents**                        | Instructions, model and schedule. Only when you tick **Agents**                                                                         |
| **Skills**                        | Instructions, bindings and the names of the files. Only when you tick **Skills and their bindings**                                     |
| **Tasks**                         | Text, status, people, links and repeat schedule. Only when you tick **Tasks**                                                           |
| **Task chat**                     | The chat of each Task, with the name the app shows beside each message. Only when you tick **Task chat threads**, which needs **Tasks** |

The last four are the boxes under **Also export**, and they start unticked. The file holds at most 1,000 Agents, 1,000 Skills and 1,000 Tasks, the most recently changed ones, and the newest 500 messages of each Task's chat. For a longer chat, the Task's `chatMessagesLeftOut` says how many older messages are not in the file.

When a part of the account cannot be read, the export still finishes, and the file's `notRead` list names that part, as in `Task T-5: exported without its chat messages, which could not be read`. An empty part that is not in the list had nothing in it. The list is absent when every read worked.

Knowledge Base documents are not part of the export. A [Workspace Backup](./workspace-backup.md) carries them.

### Secret Handling

**Real secret values are never included in exports.** This is a core security principle.

- **Include secrets checked**: Secret settings are exported as **masked** values with a `MASKED:` prefix (e.g., `MASKED:sk-***1234`). The key names are preserved so users know which values need to be filled in.
- **Include secrets unchecked**: Secret settings are omitted entirely.

The masked format shows the first 3 and last 4 characters of the original value for identification purposes. Short values (8 characters or fewer) are fully masked as `MASKED:********`.

### Export Format

```json
{
	"version": 1,
	"exportedAt": "2026-03-10T18:00:00.000Z",
	"includesSecrets": true,
	"data": {
		"profile": {
			"username": "myuser",
			"email": "user@example.com"
		},
		"works": [
			{
				"name": "My Work",
				"slug": "my-work",
				"description": "...",
				"gitProvider": "github",
				"items": [],
				"categories": [],
				"tags": [],
				"collections": [],
				"comparisons": [],
				"siteConfig": {},
				"markdownTemplate": { "header": "...", "footer": "..." },
				"schedule": { "cadence": "weekly", "status": "active" },
				"advancedPrompts": { "itemGeneration": "..." },
				"members": [],
				"customDomains": [],
				"workPlugins": [
					{
						"pluginId": "openai",
						"enabled": true,
						"settings": { "model": "gpt-6.1-sol" },
						"secretSettings": {
							"apiKey": "MASKED:sk-***abcd"
						}
					}
				]
			}
		],
		"userPlugins": []
	}
}
```

### API Endpoint

```
GET /api/account/export
```

**Query parameters:**

| Parameter         | Type    | Default | Description                                  |
| ----------------- | ------- | ------- | -------------------------------------------- |
| `includeSecrets`  | boolean | `false` | Include masked secret settings in the export |
| `includeAgents`   | boolean | `false` | Include Agents                               |
| `includeSkills`   | boolean | `false` | Include Skills                               |
| `includeTasks`    | boolean | `false` | Include Tasks                                |
| `includeTaskChat` | boolean | `false` | Include Task chat                            |

**Response**: JSON file download with `Content-Disposition: attachment`.

## Import

Import is a two-step process: **preview** then **apply**.

### Step 1: Preview

Upload a JSON file to analyze its contents before making any changes. The preview accepts version 1 files and version 2 files, the ones that also carry Agents, Skills or Tasks. Any other version is refused with _Unsupported export version_. The preview returns:

| Field                                   | Description                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `valid`                                 | Whether the file is a valid export                                                          |
| `version`                               | Export format version                                                                       |
| `includesSecrets`                       | Whether the file contains secret settings                                                   |
| `hasMaskedSecrets`                      | Whether secret values are masked (need replacing before import)                             |
| `workCount`                             | Number of works in the file                                                                 |
| `totalItemCount`                        | Total items across all works                                                                |
| `userPluginCount`                       | Number of user plugins                                                                      |
| `agentCount`, `skillCount`, `taskCount` | Number of Agents, Skills and Tasks in the file. Only for a version 2 file that carries some |
| `conflicts`                             | Works whose slugs match existing works                                                      |
| `missingPlugins`                        | Plugin IDs not installed on this instance                                                   |

### Masked Secrets Detection

If the import file contains masked secret values (`MASKED:...`), the preview sets `hasMaskedSecrets: true` and the UI displays a warning:

> This file contains masked secret values (MASKED:\*\*\*). Please open the JSON file and replace all masked values with your real API keys and credentials before importing. Masked values will be skipped during import.

During import, any secret settings that still contain masked values are **skipped** (not written to the database), and a per-plugin warning is added to the result.

### Step 2: Conflict Resolution

When a work slug in the import file matches an existing work, you choose a resolution strategy:

| Strategy      | Behavior                                               |
| ------------- | ------------------------------------------------------ |
| **Skip**      | Keep the existing work, do not import the incoming one |
| **Overwrite** | Update the existing work with the imported data        |
| **Rename**    | Import with a new slug (e.g., `my-dir-imported`)       |

With **Rename**, a **New slug** field opens below the choice, filled with `<slug>-imported`. Type
another one if you like: it is checked while you type, and when it is taken you are offered a free
one. **Apply Import** waits until every new slug is free and used only once in the import. When the
check does not answer, you can still import, and a Work whose slug turns out to be taken is left out.

The import finds a Work by its owner and its slug. A Work that stores no owner of its own, such as one
built from an Idea, counts as yours. When your Work has the same slug but another owner than the one
in the file, it is another Work: **Overwrite** is not offered, and you either skip the incoming Work or
import it with a new slug.

### Step 3: Apply

Once conflicts are resolved, the import creates/updates:

1. **Works** — creates new or updates existing based on resolution
2. **Work relations** — members, custom domains, plugins, advanced prompts, schedules
3. **Repository data** — clones the data repo, writes items, categories, tags, collections, comparisons, site config, and markdown templates, then commits and pushes
4. **User plugins** — upserts plugin configurations

A new Work is created only under a slug that can name its repositories: letters, digits, dots, hyphens and underscores, other than `.` and `..` alone. A Work whose slug is empty or has spaces, slashes or other signs is left out, the warnings name it, and the rest of the file is imported. Change its slug in the file, then import the file again. An existing Work that the file overwrites keeps its slug.

When you import into a new account, the data repository of a Work usually lives under your old Git login and cannot be found. When the clone answers that the repository does not exist, the import creates a private `<short name>-data` repository under the Git account you connected, the way a first generation does, and the Work moves to that account. It does so only for a Work the import makes, or for one an earlier import made whose content never arrived: a Work you already use keeps its owner and its repository, even when the connected login cannot see that repository. It never writes into a repository of that name that already exists there, and creates none for a Work whose short name another of your Works has. Any other clone failure, such as no answer or a refused connection, creates nothing. When the content of a Work stays in the file, the result says so, with what to do next, and names every repository the import created.

A Work remembers the Git login an import made it from, which no API answer and no export shows. So importing the same file again, after a Git account was connected for example, updates the Work the first import moved instead of making a second one. When the push of an import fails, importing the file again sends what that import wrote. When more than one of your Works came from the same entry of the file, "Overwrite" changes none of them and the warning names them.

Before you press **Apply Import**, the summary says how many private repositories the import will create and under which Git account, for the answers chosen for the short names you already use, and how many Works keep their content out because no Git account is connected. It asks the Git account the same question the import asks, so the number changes only when a repository is created or removed in between. When that question cannot be answered, the summary still opens and leaves that Work out of the number.

### Agents, Skills and Tasks

Importing an export, or pulling a GitHub Sync repository, also restores the Agents, Skills and Tasks it contains, after your Works:

| Restored   | How it comes back                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agents** | As drafts with every permission off. An Agent whose slug your account already uses is skipped and left as it is. An Agent that belonged to a Mission, an Idea or a Work is not restored. An Agent whose schedule has no upcoming time, or is longer than 64 characters, comes back without that schedule.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Skills** | Without their bindings. A Skill whose slug your account already uses is skipped and left as it is. A Skill that belonged to a Mission, an Idea, a Work or an Agent is skipped too. An export carries the names of a Skill's files but not their content: a file comes back only in the account that uploaded it, and has to be uploaded again anywhere else.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Tasks**  | As new Tasks, so importing the same file twice creates them twice. A done or cancelled Task keeps its status and the finish time of the file, which is also its last change, so old Tasks do not move to the top of the lists. A done Task without a valid finish time finishes at the import, a cancelled one has none. Any other Task starts in the backlog. The newest 500 messages of its chat come back at their own times, each as a message of the importing person that starts with its author's name, as in `lena.hart: The room is booked`. A Task goes under its parent again, and back to its Agents, when they came with the same file. Its person assignees, reviewers, approvers and repeat schedule, and its links to a Work, a Mission or an Idea, are not restored. An extra repository stays only when the account has the same repository connection and it is switched on. |

The import warnings name what was left out, except the bindings of a Skill and the rows skipped because of their slug. For Tasks, they list up to 20 Tasks with what each one lost, then count the rest. Tasks that lost nothing but their status share one line.

The result counts the Agents, Skills and Tasks that were imported and skipped. If they cannot be restored at all, your Works are still imported and the problem is listed in the import warnings.

### API Endpoints

```
POST /api/account/import/preview
POST /api/account/import/apply
```

**Preview body**: The full JSON export payload.

**Preview response**: `ImportPreview` with the counts and the short names in use (`conflicts`), and, only when there are some, the data repositories applying the file will create (`repositoriesToCreate`, each with the answer to a short name in use that creates it) and the Works whose content stays out until a Git account is connected (`worksWithoutGitAccount`).

**Apply body**:

```json
{
  "payload": { ... },
  "resolutions": [
    { "slug": "my-dir", "strategy": "overwrite" }
  ]
}
```

**Response**: `ImportResult` with counts of created/updated/skipped works, imported plugins, imported and skipped Agents, Skills and Tasks, the data repositories it created (`createdRepositories`), the Works whose content stayed in the file (`worksWithoutContent`), and any warnings or errors. The warnings and errors are in English in every language of the app.

## GitHub Sync

GitHub Sync pushes your account configuration to a private GitHub repository and can pull it back. This provides continuous backup and enables migration between instances.

### Setup

1. Connect your GitHub account in **Settings > Git Providers**
2. Go to **Settings > Data > GitHub Sync**
3. Either create a new private repository (`ever-works-config`) or connect an existing one

### Repository Structure

When you push to GitHub, the sync creates a structured file layout:

```
manifest.json                    # Version, time, and the counts of Works, Agents, Skills and Tasks
profile.json                     # Username, email, avatar
plugins/
  user-plugins.json              # User plugin configurations
works/
  my-work/
    config.json                  # Work settings
    members.json                 # Work members
    domains.json                 # Custom domains
    plugins.json                 # Work plugin configurations
    prompts.json                 # Advanced prompt overrides
    schedule.json                # Update schedule settings
    site-config.json             # Website configuration
    markdown-template.json       # Header/footer markdown
    items.json                   # Work items
    categories.json              # Categories
    tags.json                    # Tags
    collections.json             # Collections
    comparisons.json             # Comparison data
works-by-owner/
  my-org/
    my-work/                     # A second Work with the same short name, same files as above
agents/
  my-agent.json                  # One file per Agent, when Agents are included
skills/
  my-skill.json                  # One file per Skill, when Skills are included
tasks/
  my-task.json                   # One file per Task, when Tasks are included
```

The `agents/`, `skills/` and `tasks/` folders appear only when the push includes them, and the manifest's `version` is then `2`.

### Secret Handling in GitHub Sync

GitHub Sync follows the same security model as export:

- **Push with secrets enabled**: Secret values are written as **masked** placeholders (`MASKED:...`). Real credentials are never stored in the repository.
- **Push with secrets disabled**: Secret settings are omitted.
- **Pull (import from GitHub)**: Secret values are **always ignored** during import from GitHub, regardless of what is in the repository. This prevents masked values from overwriting real credentials in the database.

### Push

Exports all account data, writes the structured files to the repository, commits, and pushes.

Under **Also sync**, four boxes add **Agents**, **Skills and their bindings**, **Tasks** and **Task chat threads** to the push. They start unticked, an unticked part is left out, and Task chat threads needs Tasks. The limits are those of an export. A script that calls `POST /api/account/sync/push` can send `includeSecrets`, `includeAgents`, `includeSkills`, `includeTasks` and `includeTaskChat`. Without these fields the API pushes Agents and Skills and leaves Tasks out.

When the export behind a push cannot read a part, such as a Task's chat messages, the repository keeps the copy of that part from the last push instead of an empty one. The manifest's `notRead` and the commit message name each such part, and the next push that can read it writes it again. A part you emptied yourself arrives empty. When you empty a part of a Work, such as all its tags, its comparisons, its template or its schedule, the next push removes that part's file, so a pull from the repository does not bring the part back. A Work whose data repository holds no Work data, for example one deleted and made again on GitHub, empty or with only a README, keeps the files of the last push, and the commit says so. When two of your Works have the same short name, for example one of yours and one of an organization, one keeps `works/<short name>/` and the other gets `works-by-owner/<owner>/<short name>/`, and a pull brings back both. The owner folder keeps small letters, digits and `-` as they are and writes any other character as a code, so `nadia.k`, `nadia k` and `Nadia.K` get three folders. Short names that differ only in capitals, such as `Recipes` and `recipes`, count as one short name there, so a disk that does not tell capitals apart never mixes their files, and a short name that is not a safe folder name is left out of the push, as before. When the Work of `works/<short name>/` is deleted or moves to another owner, the Work that takes the folder over brings its own files from its owner folder, so a part a push keeps from the last one is always its own.

### Pull

Reads the structured files from the repository, reconstructs an export payload, and presents it as an import preview. The same conflict resolution flow applies.

Pull reads version 1 and version 2 repositories. A repository with `agents/`, `skills/` or `tasks/` folders brings those back too, as an import does.

### API Endpoints

```
GET  /api/account/sync/status
POST /api/account/sync/configure
POST /api/account/sync/push
POST /api/account/sync/pull
POST /api/account/sync/pull/apply
DELETE /api/account/sync
```

## Security Considerations

| Concern                        | Mitigation                                                                        |
| ------------------------------ | --------------------------------------------------------------------------------- |
| Secret leakage via export      | Secrets are always masked with `MASKED:` prefix; real values never leave the API  |
| Secret leakage via GitHub      | Push always writes masked values; pull always ignores secret values               |
| Masked values imported as real | Import detects `MASKED:` prefix and skips those values with a warning             |
| Path traversal in sync         | Work slugs are validated with `path.basename()` on both write and read operations |
| Repository tampering           | Pull operations use the same preview/conflict flow as file import                 |

## Dashboard UI

The Data Management section in Settings provides three panels:

1. **Export Data** — download button with an optional checkbox for masked secrets and the four boxes under **Also export**
2. **Import Data** — file upload with drag-and-drop, preview summary, conflict resolution, and apply flow
3. **GitHub Sync** — repository setup, push/pull buttons, secrets toggle, status display with last sync timestamps

All operations provide toast notifications for success/failure and display detailed warnings in the import results.

## Data Repository Instant Sync (EW-628)

When a Work is split across a **data repository** (Markdown + YAML edited directly by humans) and a **main repository** (rendered HTML/SSR build output), edits to the data repo can flow into the main repo on a sub-minute path instead of waiting for the next full generation tick.

Two transports drive the sync:

- **Webhook (default when the Ever Works GitHub App is installed)** — push events on the data repo's default branch debounce for 30 seconds, then call `MarkdownGeneratorService.syncFromDataRepo()` and push the resulting diff to the main repo. End-to-end latency is typically well under one minute.
- **Poller (fallback when the App is not installed)** — `DataSyncDispatcherService` ticks every minute and, for each Work whose `lastPolledAt` is older than `syncIntervalMinutes`, calls GitHub to compare the data-repo HEAD against `lastSyncedDataRepoSha`. A delta enqueues the same `syncFromDataRepo` path used by the webhook.

Both transports share a single `runExclusive` mutex on the Work, so an in-progress generation pipeline blocks a sync (and vice versa) — the deferred attempt is reflected as a `data-sync.skipped { reason: "generation-in-progress" }` row in the activity feed and resumes on the next tick.

Two feature flags gate the runtime:

- `DATA_SYNC_WEBHOOK_ENABLED` (default `false`) — when `true`, the GitHub App webhook handler routes `push` payloads through the data-sync queue.
- `DATA_SYNC_DISPATCHER_ENABLED` (default `false`) — when `true`, the scheduler ticks for Works without the App installed.

A force-sync endpoint is also exposed for operators and dashboards:

```
POST /api/works/:id/sync
```

It returns `202` with `{ status: "enqueued", outcome, stats }`, `{ status: "skipped", reason }` or `{ status: "failed", errorClass, errorTail }` (the latter when the mutex / generation pipeline blocks the run). It never throws on the "already in progress" path — that is a normal, expected outcome.

For the full design — debounce / lock TTL tunables, telemetry contract, render-parity guarantees, and acceptance matrix — see [`docs/specs/features/data-repo-instant-sync/spec.md`](../specs/features/data-repo-instant-sync/spec.md) and the linked decision record [`docs/specs/decisions/005-cache-and-lock-pluggability.md`](../specs/decisions/005-cache-and-lock-pluggability.md).
