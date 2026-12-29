---
id: settings-map
title: The Settings Map
sidebar_label: Settings Map
---

# The Settings Map

Everything you chose in the [setup wizard](./onboarding.md) — and a good deal you did not — lives
under **Settings**. This page is an orientation: what each entry in the settings navigation is for,
and which feature page covers it in depth.

Settings is laid out as a sidebar next to the page content. The sidebar has the account and platform pages in four labelled groups,
**Account**, **Organization**, **Ever Works** and **Integrations**, then a **Plugins** group, and **Safety** and
**Danger Zone** pinned at the bottom.

If the connection is lost while you save something in the settings, the page stays, the form keeps what you typed and a
message says what to do: try again, or first check whether the change is already there. The same goes for the settings of
a plugin, wherever its form opens.

## Account and platform

| Entry               | What lives there                                                                                                                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Profile**         | Your name, the Git committer name and email used in your commits, the budget-alert email toggle, your time zone, and the banner that resends the verification email while your address is unconfirmed. Your email address is shown but cannot be changed here. This is the landing page for `/settings`. |
| **Preferences**     | Theme (light, dark or system), the App Launcher position where the launcher is on, and the language Ever Works uses in this browser and in the emails it sends you.                                                                                                                                      |
| **Organization**    | The organizations you belong to and, for the one you pick, its Vision, its merge policy and its members and invitations. See [Teams & Organizations](../advanced/teams-and-organizations.md).                                                                                                            |
| **Sharing**         | One link to a read-only view of an Organization's Task board, for people without an account: turn it on or off, preview it, regenerate the link. See [Settings → Sharing](./organizations.md#settings--sharing).                                                                                         |
| **Security**        | Changing your password, seeing where you are signed in and signing out a lost device, and connecting or disconnecting Ever ID under **Connected identities** when your installation offers it. See [Ever ID](./ever-id.md).                                                                              |
| **API Keys**        | Programmatic keys for the REST API and the CLI. See [API Keys](./api-keys.md).                                                                                                                                                                                                                           |
| **Data**            | Take a dated [backup of the workspace](./workspace-backup.md), export your account data as JSON, import it back, and sync your configuration to a private GitHub repository. See [Data Management](./data-management.md).                                                                                |
| **GitHub App**      | The Ever Works GitHub App installations linked to this workspace — inspect them, re-sync the repository snapshot, and onboard a repository.                                                                                                                                                              |
| **Repositories**    | The account-level registry of repositories an Agent can be granted — manual entries, one-click GitHub App imports, and read-only rows derived from your Works. See [Repositories Registry](./repositories.md).                                                                                           |
| **Work Agent**      | The agent that turns a high-level build request into an approval-ready plan, and the guardrails it must stay inside. See [Agents](./agents.md).                                                                                                                                                          |
| **Fleet**           | Machines that are yours — enroll a node, watch it heartbeat, drain it. See [Fleet](./fleet.md).                                                                                                                                                                                                          |
| **Job Runtime**     | Whether background jobs use the platform-default runtime, your own credentials, or a provider you pick. See [Workers](./workers.md).                                                                                                                                                                     |
| **Environments**    | Named, publishable runtime recipes — pip and npm packages plus a networking posture — that you assign to an Agent. See [Environments](./environments.md).                                                                                                                                                |
| **Connections**     | External MCP servers your Agents may call as tools. Auth header values are stored encrypted and never shown again. See [MCP Connections](./mcp-connections.md).                                                                                                                                          |
| **Agent Plugins**   | Packages in the open Agent Plugins format that add skills and MCP servers to this workspace. See [Agent Plugins](./agent-plugins.md).                                                                                                                                                                    |
| **Models**          | This workspace's accounts with AI providers: which key is used first, which one takes its place, and which one is broken. Also the default model of your Agents. See [below](#several-accounts-for-one-ai-provider).                                                                                     |
| **Digest**          | Scheduled activity briefings and their cadence. The personal digest and the organization digest are separate settings — turning one on never changes the other.                                                                                                                                          |
| **Ever Platform**   | This installation's connection to Ever Platform and its anonymous usage statistics. Listed while the API has that module; only a platform administrator can change anything there. See [Anonymous usage statistics](../ever-platform/anonymous-statistics.md).                                           |
| **Notifications**   | The event × channel preference grid, plus the optional Novu inbox embed. Each switch saves as soon as you change it, with quiet hours and **Reset to recommended** on the same page. See [Notifications](./notifications.md).                                                                            |
| **App Launcher**    | Your arrangement of the top-bar [App Launcher](./app-launcher.md) — which tiles are shown, pinned and in what order. Listed only while an operator has the launcher switched on (`EVER_WORKS_APP_LAUNCHER_ENABLED`, off by default).                                                                     |
| **Channels**        | Where a notification goes once it leaves the bell — Discord, Slack, Telegram, WhatsApp and Novu — with **Test** and **Remove** on every row. Lives at `/settings/integrations/channels`.                                                                                                                 |
| **Email Addresses** | Tenant-managed inbound and outbound addresses for Agents, at `/settings/integrations/emails`. Add one with the **Add address** wizard, see [below](#adding-an-email-address). The feature itself: [Agent Email & Inboxes](./agent-email.md).                                                             |
| **Webhooks**        | Signed HTTPS callbacks to an endpoint you own, at `/settings/integrations/webhooks`. The signing secret is shown once. See [Outbound Webhooks](./webhooks.md).                                                                                                                                           |
| **Ever Gauzy**      | Connect this workspace to Ever Gauzy so tasks, teams, goals and more stay in sync in both directions, at `/settings/integrations/ever-gauzy`.                                                                                                                                                            |
| **Billing**         | Your plan, balance, invoices and the credits ledger. See [Credits & Billing](./credits-and-billing.md).                                                                                                                                                                                                  |
| **Usage & Credits** | Where the credits went — per day, model, agent and Work. See [below](#usage--credits).                                                                                                                                                                                                                   |
| **Safety**          | What your Agents may do on their own, kind of work by kind of work, and the log of what was stopped. Everyone in the workspace can read it, only its owner can change it. See [below](#safety).                                                                                                          |
| **Danger Zone**     | Exporting your account data and deleting your account, behind a typed-email confirmation, below a note that says when the workspace was last backed up. Always last in the sidebar.                                                                                                                      |

**Fleet** sits directly above **Job Runtime** on purpose: Fleet is _where_ work can run, Job Runtime
is _how_ it gets dispatched.

**Environments** sits directly below it for the same reason: Job Runtime decides _how_ a run is
dispatched, an Environment decides _what is installed_ inside it and _which hosts it may reach_.

**App Launcher** (`/settings/app-launcher`) sits directly after **Notifications**. Like **Fleet**, which
disappears when `FLEET_ENABLED` is off, it depends on the deployment: with the launcher switched off there is no
entry, and the page answers not found. The per-Work switch that puts a Work on the launcher, **Show in App
Launcher**, is not here but in that Work's **Settings → General**. An [App Work](./app-works.md) (a preview) also
has an **App spec** tab in its own settings.

**Channels**, **Email Addresses**, **Webhooks** and **Ever Gauzy** point at `/settings/integrations/...` rather than a top-level
path. The **Integrations** group label above them is deliberately not a link: `/settings/integrations` has
no index page and soft-404s, so always link the pages directly. **Channels** and **Email Addresses**, together
with **Notifications**, are also the only in-product entry points to those pages — before they were
added the pages existed but could be reached only by typing the URL.

### Safety

**Settings → Safety** (`/settings/safety`) has three parts.

**What the platform enforces** lists five guarantees, each with a **Show me** link to the page where you can check it.

**The trust ladder** has one row per kind of work (browse the web, publish or merge, run commands on a computer, …) and
four rungs: **Off** refuses it, **Draft** stops it and shows what would have happened, **Ask** stops it until you
approve, **Auto** lets it happen. Moving down takes effect at once. Moving up goes one rung at a time and shows you the
last 30 days first; moving to **Auto** also asks you to type the name of the row. Some rows stop at **Ask**, and
**Buy, refund, move money** is never available to an Agent.

A row marked **Not enforced yet** shows a starting setting: your Agents keep working as they do today until you choose a
rung for that row, or press **Enforce**. **Back to the starting setting** takes your choice away again.

Every change of a rung, for the workspace or for one Agent, is one line in [Activity](./activity.md): who changed it,
which kind of work, from which rung to which, and the note when there is one. Choosing the rung a row already has writes
nothing.

**What was stopped** lists the last 7, 30 or 90 days, with filters by rule, kind of work and Agent. Every line names its
Agent, or says **Deleted agent** when it is gone. With more than 200 Agents, the filter has a search field. A day with
many identical stops is one line you can open.

A stopped e-mail or channel message, a commit and a pull request wait in **My Decisions** for 14 days with their exact
content. Approve one and exactly that is done, once ([how it works](./inbox.md#a-stopped-action)). A stopped action on
one of your computers waits there too. Any other stopped action, such as deleting something or spending credits, does
not run later by itself: move the rung, then let the Agent do it again. Moving a rung to **Off** also drops what was
waiting for that kind of work, and nothing of it happens.

To make one Agent more careful than the rest, open its **Safety** tab (`/agents/:id/safety`). It shows the same rows,
starting from the workspace ladder, and only goes down: choose a lower rung and it holds that Agent alone, at once.
**Back to the workspace setting** takes it away again. To let an Agent do more, change the workspace ladder.

### Adding an email address

**Settings → Email Addresses** (`/settings/integrations/emails`) renders the list of registered tenant
addresses — **Address**, **Direction**, **Provider**, **Verified**, and per-row **Send confirmation**, **Disable** and **Remove** — and an
empty registry says so. The header's **Add address** button opens a four-step wizard: what the address is for, which
provider plugin handles it, the address itself, then a confirmation email for an address that sends. You can also register addresses over
the API:

1. `POST /api/email/addresses` with the `address`, a `direction` (`outbound`, `inbound` or `both`)
   and the `pluginId` plus `providerSettings` of the email provider plugin that carries it.
2. `POST /api/email/addresses/:id/verify` to send the verification mail that flips the row's
   **Verified** column.
3. `GET /api/email/addresses` (optionally `?direction=`) to confirm the registry now matches what the
   settings table shows.

The rest of the feature — outbound and inbound addresses, provider plugins,
routing rules, per-Agent assignment — is described in
[Agent Email & Inboxes](./agent-email.md).

### Several accounts for one AI provider

**Settings → Models** (`/settings/models`) holds the accounts of the workspace you are in, grouped by AI provider and
numbered in the order they are used. Agents use the first account that works. When it is paused, has expired or its
key was refused, the next calls use the one below it; the row marked **Used for the next call** is the one that answers now.

A call doesn't have to fail for that. When the provider refuses the account in the middle of a run, because of its key,
because no money is left on it or because it got too many requests, the same call is sent again with the next account of
that provider, up to three accounts in all. An account without money is passed over for half an hour, one with too many
requests for as long as the provider asks (a minute if it doesn't say), and then it is used first again. If no account
answers, the run shows the first refusal.

- **Add account** asks for a name and the provider's own secret fields, and checks the key with the provider before
  anything is saved. A stored key is never shown again, to anyone. The button stands beside each provider in the list;
  **Add another provider** above the list is there while a provider has no account yet.
- A key the provider refuses is never saved. When the provider gives no answer about it (it is down, busy or out of
  money for this account), the dialog says so and offers **Try again** and **Save anyway**. A key saved that way reads
  **Not checked yet**, agents use it, and it is checked again by itself within six hours, or at once with
  **Check now**. **Replace key** works the same, and the old key stays in use until the new one is saved.
- The menu of a row has **Move up**, **Move down**, **Check now**, **Rename**, **Replace key**, **Pause** and
  **Remove**. Replacing a key keeps the name, the place and the history of the account; removing one says first which
  account the calls use afterwards.
- A provider can have up to 8 accounts and a workspace up to 32.
- In an organization everybody can see the accounts; where the installation enforces the admin role, only admins can
  change them.

People who may change the accounts also see one line under the header of every page when a provider refuses a key, when
a key has expired, or in its last three days. The line says which account takes over. Closing it lasts until the problem
changes.

A key set for a Work itself still wins for that Work. Without a working account, calls use the key in the provider's
own settings under **Plugins**, as before.

### One default model for all your Agents

**Default model**, at the end of the same page, is the AI provider and model for every Agent that has none of its own.
Choose both and click **Save default**; Agents use it from their next run. A model you type yourself is saved too, with
a note when the provider doesn't list it. **Use the providers' own settings** removes the default, and each provider
uses the model in its own settings under **Plugins** again.

When the AI provider you choose has no key that works, the form says so and **Add a key** opens the dialog for it. You
can save the default anyway. The model settings of an Agent show the same line, except for an Agent in a Work: the
Work can hold a key of its own.

An Agent with its own provider or model keeps it, and in a Work with its own AI provider that provider answers. Changing
the default takes the same right as changing the accounts; everybody else in the workspace sees the value.

## The Plugins section

Below the fixed groups, a **Plugins** group lists your plugins by category. Each entry opens the
plugins of that category so you can enable and configure them; a small dot marks a category
containing a plugin whose required settings are not filled in yet.

Every category entry is one route, `/settings/plugins/<category>` — `/settings/plugins/ai-provider`,
`/settings/plugins/vector-store`, `/settings/plugins/connector`, and so on. Bare `/settings/plugins`
has no content of its own and **redirects to `/settings/plugins/ai-provider`**, so name the category
explicitly whenever you link or bookmark one.

Categories are listed alphabetically. On the hosted platform they are:

| Category          | What it configures                                                               |
| ----------------- | -------------------------------------------------------------------------------- |
| **AI Providers**  | The provider that powers generation — the [wizard's](./onboarding.md) AI choice. |
| **Database**      | Where your Works store their data — the wizard's DB Storage choice.              |
| **Deployment**    | Where Works get deployed — the wizard's deployment choice.                       |
| **Git Providers** | Where Work repositories live — the wizard's Git Storage choice.                  |
| **Pipeline**      | The generation pipeline a Work runs.                                             |
| **Search**        | Search backends used during research.                                            |
| **Utility**       | Assorted helper plugins.                                                         |
| **Vector Store**  | Embedding backends behind the [Knowledge Base](./knowledge-base.md).             |

This section is **built from what your installation actually has**: only categories containing at
least one enabled plugin with user-configurable settings appear, so the list is shorter or longer
depending on the install. **Pipeline** is the exception — it stays listed even with no pipeline
plugin enabled, because the page also carries a global default selector. If your installation ships
no configurable plugins at all, the section is absent entirely.

For what plugins are and how they fit together, see the
[Plugin System](../plugin-system/index.md).

## Usage & Credits

**Settings → Usage & Credits** (`/settings/usage`) answers "where did my credits go?". One reporting
period drives the whole page — the summary tiles and all four charts.

**Choosing the period.** The controls at the top offer:

- **7d** and **30d** — rolling windows.
- A **calendar month** picker, offering the last twelve months, newest first. The page defaults to
  the current month.

**What the page shows.** A row of summary tiles for the period (credits balance, credits used,
credits added, credits expired when any did, spend, tasks completed, Works active, agent runs), followed by four breakdowns:

| Chart              | What it breaks down                                  |
| ------------------ | ---------------------------------------------------- |
| **Usage per day**  | Spend for each day in the period.                    |
| **Usage by model** | Which AI models the spend went to.                   |
| **Usage by agent** | Which [Agents](./agents.md) spent it.                |
| **Usage by Work**  | Which [Works](./creating-a-work.md) it was spent on. |

Rows that cannot be attributed to a model, agent or Work are grouped as **Unattributed** rather than
dropped. A period with no activity says so instead of drawing an empty chart.

**Export CSV** downloads every usage event in the selected period as a CSV file, so you can do your
own analysis or reconcile against an invoice.

The full ledger behind these numbers — what counts as a credit movement, and what the tiles are
summing — is documented in [Credits & Billing](./credits-and-billing.md). For capping spend _before_
it happens rather than reviewing it afterwards, see [Budgets & Usage](./budgets-and-usage.md).

### The Costs tab

The page has three tabs: **Overview** (everything above), **Costs** and **Breakdown**. Costs is a separate deep link,
`/settings/usage?tab=costs`, and it answers a different question: not "where did my credits go?" but
"what did the AI actually cost, and which Agent spent it?".

The tabs fetch disjoint sets of endpoints and only the active one loads, so opening Costs costs
the Overview nothing — and vice versa. An unrecognised `?tab=` value falls back to Overview rather
than 404ing.

**Choosing the window.** Costs uses rolling day windows only — **7d**, **30d** or **90d**, defaulting
to 30. `?windowDays=` is honoured server-side, so `/settings/usage?tab=costs&windowDays=90` renders
the 90-day view directly. It does not accept the calendar-month periods the Overview tab offers.

**What the tab shows.** Three tiles — **Total spend**, **Agent runs**, **Average per run** — then four
panels:

| Panel                       | What it breaks down                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Spend per day, by agent** | Daily spend stacked by [Agent](./agents.md), with the biggest spenders named and the rest as **Other agents**. |
| **By agent**                | Cost, runs and average per run for each Agent.                                                                 |
| **By model**                | Cost and share of the window per model, with the units behind each number.                                     |
| **Most expensive runs**     | The costliest runs — cost, agent, task, model, start time and status.                                          |

Spend that cannot be attributed to an Agent is shown as **Unattributed**, and an Agent you have since
deleted appears as **Deleted agent**, so the panels always add back up to the tile.

**One number is deliberately missing.** There is no cache-hit rate, and the page says so inline: the
metering path does not record cached-read tokens yet, so the figure cannot be computed honestly
rather than guessed.

### The Breakdown tab

`/settings/usage?tab=breakdown` answers what the spend was **for**. It uses the same rolling windows as Costs (**7d**,
**30d**, **90d**) and has three panels:

| Panel               | What it shows                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| **By tool**         | Web searches, page reads, screenshots, AI models, connected tools and so on, ranked by credits, then by cost. |
| **By Mission**      | The spend of the Tasks each [Mission](./missions.md) raised. Everything else is **Not in a Mission**.         |
| **By kind of cost** | Your own provider accounts, credits and add-ons. Every call belongs to exactly one of them.                   |

The first two panels show the ten largest rows and an exact **Everything else** row; **See all** opens the full list. The
name of a tool or a Mission opens its runs in the run list, over the same days. A tool without a link was only used
outside runs, for example in a chat. A kind of cost without a single call shows a dash and the reason, because
nothing was measured. Spend recorded before it was split this way is named apart under the last panel and is in none of
the lists. When one panel cannot be read, it says so and is tried again alone.

## Pages the sidebar does not list

Five settings surfaces have no sidebar entry of their own. Four hang off an entry that does, and the
fifth is reached by its address only. All five are ordinary, linkable URLs.

| Page                            | Route                              | Reached from                                                                                                     |
| ------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Billing → Payment method**    | `/settings/billing/payment-method` | The **Manage payment methods** link on the Billing page's payment card.                                          |
| **Billing → Price list**        | `/settings/billing/price-list`     | The **See what a credit buys** link on Billing and on Usage & Credits.                                           |
| **Usage & Credits → Costs**     | `/settings/usage?tab=costs`        | The **Costs** tab at the top of Usage & Credits — see [above](#the-costs-tab).                                   |
| **Usage & Credits → Breakdown** | `/settings/usage?tab=breakdown`    | The **Breakdown** tab at the top of Usage & Credits, see [above](#the-breakdown-tab).                            |
| **Ever ID administration**      | `/settings/admin/ever-id`          | Its address only, for platform administrators; others get a 404. See [Ever ID](./ever-id.md#for-administrators). |

### Billing → Payment method

`/settings/billing/payment-method` is where cards are added, replaced and removed. Before it existed a
card could only be stored as a side effect of buying credits; `/settings/billing` keeps its read-only
summary card and simply links here.

1. Go to **Settings → Billing** (`/settings/billing`) and, on the payment-method card, click **Manage
   payment methods**.
2. Under **Stored cards**, review what is on file — brand, last four digits and expiry, with the active
   card badged **Default**.
3. Click **Add card**. You are redirected to the payment provider's own hosted page: no card field is
   ever rendered by Ever Works and no card number is posted to any of our routes. What comes back is
   the brand, last four and expiry plus an opaque handle.
4. Use **Make default** on another row to switch which card is charged, and **Remove** to delete one.
5. **Back to billing** returns you to `/settings/billing`.

Two rules the page enforces for you:

- **You cannot remove your last card while a paid plan is active.** The screen explains it, and the
  API refuses it regardless of what any client offers.
- **The whole surface is gated.** Payments sit behind a server-side switch that is off by default and
  additionally require a configured billing provider; with either missing you get a "coming soon"
  card instead of buttons that would error. See [Credits & Billing](./credits-and-billing.md).

## Related pages

- [Onboarding & Setup Wizard](./onboarding.md) — where most of these settings are first chosen.
- [Credits & Billing](./credits-and-billing.md) — the ledger, plans and the Billing page.
- [Budgets & Usage](./budgets-and-usage.md) — caps that gate spend before a call runs.
- [Plugin System](../plugin-system/index.md) — what the Plugins group is listing.
- [Repositories Registry](./repositories.md) — the registry behind the Repositories entry.
- [Environments](./environments.md) and [MCP Connections](./mcp-connections.md) — what an Agent's run
  has installed, and what it may call.
- [Notifications](./notifications.md) — the Notifications and Channels entries in depth.
- [Agent Email & Inboxes](./agent-email.md) — the feature behind the Email Addresses shell.
