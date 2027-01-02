---
id: skills-catalog
title: 'Skills Catalog'
sidebar_label: 'Skills Catalog'
---

# Skills Catalog

A **Skill** is a reusable, versioned block of Markdown-with-frontmatter
instructions that an Agent pulls in when it's relevant — the same
`SKILL.md` shape used by the open **agentskills** standard. Ever Works
ships Skills as a plugin capability (`skills-provider`) and sources a
curated public catalog from the [`ever-works/skills`](https://github.com/ever-works/skills)
GitHub repo.

This page covers the catalog **format**, the first-party provider
**plugin**, the sixteen built-in **go-to-market Skills**, and how Skills
**attach to Agents**. For the REST endpoints (catalog reads, per-user
installs), see the [Skills API](/api/skills).

:::note Where to find it
Skills have no sidebar entry of their own — nobody browses Skills without an
Agent in mind — so the catalog is the **Skills** sub-tab of
**Sidebar → Teams → Agents tab** (`/agents/skills`), beside **Agents** and **Activity**. Its tabs
(**Installed / Available / Custom**), search, **Browse templates** and **New
Skill** are unchanged. The old `/skills` link and the `/agents#skills` anchor still work: both redirect to
that sub-tab, and `/skills` carries your filters across. Skill detail pages
(`/skills/:id`), `/skills/new` and `/skills/templates` are unchanged, as is
the per-Agent **Skills** tab on an Agent's detail page.
:::

**Key sources:**

- `packages/plugins/everworks-skills/src/everworks-skills.plugin.ts` — the provider plugin
- `packages/plugins/everworks-skills/package.json` — plugin manifest (`autoEnable`, capability)
- [`ever-works/skills`](https://github.com/ever-works/skills) — the public catalog repo (`manifest.json` + `skills/<slug>/SKILL.md`)
- `ever-works/agents` → `schema/skills.schema.json` — the `skills.yml` attach schema
- `packages/contracts/src/skills/gtm-skills.ts` — the sixteen first-party go-to-market Skills
- `packages/plugins/everworks-skills/src/gtm-catalog.ts` — how those definitions become catalog entries

## The `SKILL.md` format

Each Skill is a folder in the catalog repo containing a `SKILL.md` file:
YAML frontmatter followed by the instruction body. The frontmatter
follows the agentskills standard — `name` and `description` are the
required keys, and additional keys are preserved as-is. A real example
from the catalog (`skills/check-pr/SKILL.md`):

```markdown
---
name: check-pr
description: >
    Check a GitHub, GitLab, or Perforce PR/MR/CL for review comments,
    failing checks, and PR-body gaps. Use when asked to inspect, fix, or
    prepare a change for submission.
license: MIT
compatibility: Requires git and gh, glab, or p4 installed and authenticated.
metadata:
    author: greptileai
    version: '1.3'
allowed-tools: Bash(gh:*) Bash(glab:*) Bash(git:*) Bash(p4:*)
---

# Check PR

Analyze a pull request … then help address any issues found.
```

The provider parses this with `gray-matter`, guaranteeing `name` and
`description` (falling back to the manifest row or slug) while preserving
any extra frontmatter keys (`allowed-tools`, `metadata`, etc.).

## The public `ever-works/skills` catalog

The catalog repo has a top-level `manifest.json` that indexes each Skill.
Every row carries a `slug`, a `skillPath` pointing at its `SKILL.md`,
plus curated `name`/`summary`/`tags`/`version` and — importantly —
**`license` and `sourceUrl` attribution** for Skills adapted from
upstream sources.

At the time of writing the catalog ships **10 Skills**, each with its
license and source attributed:

| Skill              | License    |
| ------------------ | ---------- |
| `skill-creator`    | Apache-2.0 |
| `mcp-builder`      | Apache-2.0 |
| `webapp-testing`   | Apache-2.0 |
| `frontend-design`  | Apache-2.0 |
| `brand-guidelines` | Apache-2.0 |
| `internal-comms`   | Apache-2.0 |
| `claude-api`       | Apache-2.0 |
| `check-pr`         | MIT        |
| `pr-report`        | MIT        |
| `doc-maintenance`  | MIT        |

## The `everworks-skills` provider plugin

`@ever-works/everworks-skills-plugin` is the first-party
`skills-provider` plugin. Its behavior (verified in
`everworks-skills.plugin.ts`):

- **Catalog source.** It fetches `manifest.json` from the configured repo
  and branch over a plain HTTPS GET (the repo is public — no auth), then
  fetches each row's `SKILL.md`, parses the frontmatter, and caches the
  union in memory with a configurable TTL (`cacheTtlSeconds`, default 1h,
  clamped to `[0, 86400]`).
- **Configurable target.** Admin settings `catalogRepo`
  (`PLUGIN_EVERWORKS_SKILLS_REPO`, default `ever-works/skills`) and
  `catalogBranch` (`PLUGIN_EVERWORKS_SKILLS_BRANCH`, default `main`)
  point it at a different catalog; both are validated against strict
  repo/branch patterns. The plugin is `admin-only`.
- **`BUILTIN_CATALOG` fallback.** If the repo is unreachable, the
  manifest is malformed, or any `SKILL.md` fetch fails, the plugin falls
  back to a small built-in catalog so it always returns _something_ and
  self-recovers when the repo is reachable again. The fallback contains
  **three** built-in Skills: `cron-defaults`, `secret-handling`, and
  `commit-message-style`.
- **Update checks.** `checkForUpdates(installedVersions)` compares
  installed versions against the catalog and reports the Skills whose
  version changed.

### Updating an installed Skill

When the catalog has a newer version of a Skill you installed, its card shows
**Update available** and its page offers the update. Nothing changes until you
confirm. The new version replaces the title, the description, the header fields
and the instructions; what the Skill is attached to, its command, its files and
its switch stay. If you changed the Skill after you installed it, the
confirmation says that your changes will be replaced. For a Skill installed
before this was recorded, it says so in case you did.

### `autoEnable`

The plugin's `package.json` declares it under an `everworks.plugin`
manifest with:

```json
{
	"everworks": {
		"plugin": {
			"id": "everworks-skills",
			"capabilities": ["skills-provider"],
			"autoEnable": true,
			"defaultForCapabilities": ["skills-provider"],
			"distribution": "registry"
		}
	}
}
```

`autoEnable: true` means the platform turns the provider on without a
manual step, and `defaultForCapabilities` makes it the default resolver
for the `skills-provider` capability — so the curated catalog is
available out of the box.

## Go-to-market Skills

Sixteen first-party Skills ship **inside the platform** rather than in the
catalog repo. They are typed definitions in `@ever-works/contracts`
(`packages/contracts/src/skills/gtm-skills.ts`), projected into ordinary
catalog entries by the first-party skills provider — so they install,
render and attach through exactly the same path as a `SKILL.md` from the
public [`ever-works/skills`](https://github.com/ever-works/skills) repo,
and **a published Skill with the same slug wins over the built-in one**.

Two things follow from that, both visible in
`packages/plugins/everworks-skills/src/gtm-catalog.ts`:

- **The contract becomes the body.** The projection renders each
  definition's declared inputs and outputs as an **Inputs** table and an
  **Outputs** table above the instruction text, and keeps `stage`, `inputs`
  and `outputs` as extra frontmatter keys — which the parser preserves
  verbatim — so a Skill's contract survives install and stays inspectable.
- **The pack is served on both catalog paths.** The sixteen are unioned
  into the live `manifest.json` listing _and_ into the `BUILTIN_CATALOG`
  fallback described above, so they are available whether or not the
  catalog repo is reachable.

| Stage       | Skill                    | Slug                       | What it produces                                                                       |
| ----------- | ------------------------ | -------------------------- | -------------------------------------------------------------------------------------- |
| `research`  | Lead research            | `lead-research`            | `contacts` — name, company, title and a source reference; no source, no lead.          |
| `research`  | Competitor watch         | `competitor-watch`         | `signals` — dated observations, each with a source URL and the focus area it hits.     |
| `research`  | News signal detection    | `news-signal-detection`    | `signals` — relevance-ranked news items with source URL and publish date.              |
| `qualify`   | Lead scoring             | `lead-scoring`             | `scored_contacts` — a `score` of 0–100 plus `scoreReasons` per contact.                |
| `qualify`   | Risk filter              | `risk-filter`              | `scored_contacts` again, now carrying `riskScore`, `riskReasons` and an excluded flag. |
| `draft`     | Outreach personalization | `outreach-personalization` | `drafts` — one per contact, each with `ref`, `channel`, `subject` and `body`.          |
| `draft`     | Newsletter drafting      | `newsletter-drafting`      | `drafts` — a single issue: subject line plus sectioned body.                           |
| `draft`     | Social scheduling        | `social-scheduling`        | `drafts` — channel-fit posts, each with its planned slot in the calendar.              |
| `draft`     | Digest compilation       | `digest-compilation`       | `drafts` — a digest of sections, change highlights and a trend view.                   |
| `act`       | CRM sync hygiene         | `crm-sync-hygiene`         | `action_log` — prepared record writes, each with its field diff and reason.            |
| `follow-up` | Follow-up cadence        | `follow-up-cadence`        | `follow_up_queue` — queued touches with a due offset and the rationale for each.       |
| `follow-up` | Reply detection          | `reply-detection`          | `reply_state` — per-thread classification, confidence and routing decision.            |
| `enrich`    | Contact enrichment       | `contact-enrichment`       | `enriched_contacts` — filled fields with a source note recorded per fill.              |
| `measure`   | Search-visibility audit  | `seo-audit`                | `campaign_report` — prioritized findings with page reference, impact and fix.          |
| `measure`   | Campaign reporting       | `campaign-reporting`       | `campaign_report` — counted totals, insights and next-cycle variant hints.             |
| `measure`   | Engagement analysis      | `engagement-analysis`      | `campaign_report` — per-variant and per-segment engagement with a confidence call.     |

Output keys repeat on purpose: three `measure` Skills all write
`campaign_report`, and `risk-filter` reads and rewrites the same
`scored_contacts` that `lead-scoring` produced. The keys are the
go-to-market pipeline's own stage vocabulary, so a Skill's contract can be
read straight against the stage that invokes it.

:::note No Skill for the `review` stage
The pack covers seven of the pipeline's eight stages. There is deliberately
**no Skill for `review`** — that stage is a human gate, not a prompt. See
[Campaigns](./campaigns.md) for how the gate and its approvals work.
:::

Where to find them: the same **Skills** sub-tab of **Sidebar →
Teams → Agents** (`/agents/skills`) as every other Skill — same tabs, same
search, same install and attach path — and on an Agent's own **Skills** tab.
The prebuilt go-to-market Agent templates already name these slugs as their
suggested Skills.

## Attaching Skills to Agents

An Agent template declares which Skills it wants via a `skills.yml`
manifest. The schema (`ever-works/agents` →
`schema/skills.schema.json`) has two required arrays, `required` and
`recommended`, each a list of `{ slug, why }` entries:

- **`required`**: Skills the Agent needs to work at all.
- **`recommended`**: Skills that help but are optional.

The Create-Agent wizard does not read `skills.yml` yet: picking a template
fills in only the name and title. Attach the Skills on the Agent's
**Skills** tab after you create it.

Each entry needs a `slug` (kebab-case, resolved against the
`ever-works/skills` catalog) and a `why` (8–200 chars, a short reason
for the Skill). A real example (`templates/starter-coder/skills.yml`):

```yaml
required:
    - slug: git
      why: The Coder branches, commits, and pushes for every Task.
    - slug: github-pr
      why: Opening the PR, polling reviewers, and replying to inline comments.
    - slug: test-runner
      why: The Coder must run lint, type-check, and tests locally before pushing.
recommended:
    - slug: code-search
      why: Read first, edit second. A fast repo-wide search makes the read step cheap.
```

:::note Unknown slugs are ignored, not rejected
A `skills.yml` slug that doesn't (yet) resolve against the catalog is
**ignored by the wizard, not rejected** (per the schema's own
description). This keeps templates forward-compatible with Skills that
haven't landed in the catalog.
:::

## Repairing a Skill that is not ready

A Skill that no run can use says why, on its card and on its page. The repair
is offered right there:

- **Not reaching any agent**: "Fix it here" lets you choose what it is attached
  to. When everything it is attached to is switched off, you see the list and
  switch it back on.
- **Missing requirements** or **Blocked by your access rules**: "Fix it here"
  lists what is missing, each with a link to the row where it is set. A
  credential only an operator can set keeps its name and says so.
- **Switched off**, **Not checked yet** and **Couldn't check** are repaired by
  the one button in the badge.

"Ask an Agent to fix this" hands the repair over. The Agent you choose gets one
private Task that lists exactly what is missing, and starts on it. Until that
Task is done or cancelled the Skill shows "Repair in progress" with a link to
it, and nobody can open a second one. When the Task is finished, the Skill is
checked again within two hours, or at once with "Re-check".

## Saving a finished run as a Skill

A run that went well can become a Skill, so the next run repeats it. The
text is drafted from what the run did, and **no run uses it before a
person has read and accepted it**.

1. Open the run under **Agents → Activity** and choose **Save this as a
   Skill**. A form asks what to attach it to, and takes an optional title and
   one thing to stress.
2. The draft is written in the background, in about a minute. The run page
   then shows **View the Skill from this run**.
3. The Skill's page says **Needs your review**. Read the text, correct it, then
   choose **Accept** or **Discard**. When nothing uses the Skill yet, the page
   offers to attach it in the same step.

Good to know:

- Only a run that finished cleanly can be saved, and only by the person it
  belongs to. One run gives one Skill: asking again answers with the same one.
- The draft is attached to the Agent of the run unless you name something
  else.
- What the run saw is treated as untrusted text. Secrets, e-mail addresses,
  phone numbers and similar personal data are taken out before the text is
  drafted, and the draft is checked again before it is stored.
- When a run holds nothing worth repeating, no Skill is kept.
- An account export marks a Skill nobody has accepted yet, and an import
  brings it back as one that still waits.

The routes are on the [Skills API](/api/skills) page.

## Skills of a Work

The **Skills** tab of a Work, between the Worker and the Plugins, shows the
Skills the Work follows. Its owner attaches a Skill from the library there and
decides what each one is used for:

- **Generation**: the runs the owner starts or schedules follow the Skill when
  they write the content of the Work. It is on when you attach a Skill in this
  tab, and is not offered for a Work whose content is not generated.
- **Agents of this Work**: the Agents that belong to the Work follow the Skill
  in their runs.

A Skill that is switched off or waits for your review stays in the list with a
note, because no run uses it. Skills attached to your whole account reach the
Work too and are listed below; open one to detach it.

A Skill's own page has the same choice in its **Bindings** section. For a Work
and for the whole workspace, the box **Also use it when content is written**
switches the Skill on for generation, while you attach it or later. A Skill
whose text is longer than about 16,000 characters does not fit into a
generation run and is left out; the box says so. A Skill can be attached to the
same place only once. Where an older account has it twice, **Remove one** takes
the second one away.

## Related pages

- [Skills API](/api/skills) — catalog reads and per-user install endpoints.
- [Agents Catalog](./agents-catalog.md) — the starter-agent templates that
  ship the `skills.yml` manifests.
- [Agents (Your AI Employees)](./agents.md) — the Agent product concept.
- [Campaigns](./campaigns.md) — the go-to-market Work the sixteen built-in
  Skills were written for, and the pipeline stages they map onto.
