---
id: notifications
title: Notifications, Channels & Preferences
sidebar_label: Notifications
description: The in-app bell, the Slack / Discord / Telegram / WhatsApp / Novu delivery channels, and the event-to-channel subscription API that decides what reaches you where.
---

# Notifications, Channels & Preferences

Ever Works runs work while you are not watching, so it needs a way to tell you what happened. That
happens in three layers, and they are deliberately independent: the **bell** always records
everything in-app, **channels** push the same events out to Slack, Discord, Telegram, WhatsApp or
Novu, and **event subscriptions** decide which event reaches which channel.

| Layer                    | Where it lives                                                                                 | Status in this version                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **In-app notifications** | The bell in the dashboard header                                                               | Shipped — unread count, read/read-all, dismiss, persistent alerts.                                  |
| **Novu inbox embed**     | Settings → Notifications                                                                       | Shipped, opt-in — renders only when Novu is configured (see below).                                 |
| **Channels**             | Settings → Channels (`/settings/integrations/channels`)                                        | Shipped: add, test, edit, pause, recent deliveries, remove; five providers.                         |
| **Event subscriptions**  | Settings → Notifications, `/api/notifications/matrix/*` and `/api/notifications/preferences/*` | Shipped. The Settings grid saves each switch as you change it; the API does the same from a script. |
| **Digests**              | Settings → Digest (`/settings/digest`)                                                         | Separate feature — see [Digests](./digests.md).                                                     |

The in-app layer is kept by default. A notification is written to the bell first, so nothing you
muted is lost: you can go back and read it. The exception is an event whose channel list leaves out
`in-app`. It is written silently and stays out of the bell and of the unread number. The **Muted**
filter shows it, in the bell and on the page of all notifications, and
`GET /api/notifications?includeSilent=true` returns it.

## How a notification travels

```mermaid
flowchart TD
    P[Producer<br/>credits depleted, generation failed,<br/>agent escalation, git auth expired…]
    N[In-app notification row<br/>always written — the bell]
    F[Fanout event]
    R{Subscription resolver}
    S1[Your subscription for this event]
    S2[Organization default map]
    S3[Event type defaultChannels]
    S4[in-app only]
    M{Category muted?}
    Q{Inside quiet hours<br/>and not urgent?}
    D[Deliver now via channel plugin]
    L[Held until end of window]
    P --> N
    P --> F --> R
    R --> S1 --> M
    R --> S2 --> M
    R --> S3 --> M
    R --> S4 --> M
    M -- yes --> N
    M -- no --> Q
    Q -- yes --> L
    Q -- no --> D
```

A mute means "don't tell me", so muted categories are **dropped** from external channels. Quiet
hours mean "not right now", so non-urgent events are **deferred** to the end of the window rather
than dropped. Events flagged `urgent` bypass quiet hours, except the ones marked as needing an
opt-in. Those wait like the rest unless you turn on **Let every urgent event through during quiet
hours**.

## In-app: the bell

The bell sits in the dashboard header on every page.

- **Unread badge.** A red counter on the bell, capped at `99+`. The dashboard polls the unread count
  every **30 seconds**, so a new alert appears without a page reload.
- **Opening the dropdown** loads your **20 most recent** notifications. Each row shows a type icon,
  the title, a two-line message, a relative timestamp, and an action link when the producer set one.
- **Clicking a row** marks it read and follows its action link. Navigation is restricted to
  same-origin paths, so a notification can never bounce you to an external site.
- **Your language.** Notifications are written in the language you use the app in, with amounts,
  numbers and dates the way that language writes them. In English stay: what an Agent asks you,
  digests, entries of your Inbox, the reasons of a Goal, the notices of App Works, the error text of a
  provider, and notifications from before this existed.
- **All notifications**, at the foot of the dropdown, opens the page with every one of them (below).
- **Mark all as read** appears in the dropdown header while anything is unread.
- **Muted**, in the dropdown header, shows the 20 most recent notifications of events whose
  **In-app** switch is off. Each one carries a **Muted** mark. Press it again for the normal list.
  While it is on, **All notifications** opens the page with the same filter.
- **Dismiss** is the `×` on each row, which hides it from the list. **Persistent** notifications —
  the critical ones, such as an exhausted credit balance — deliberately have no dismiss button and
  stay until the underlying condition is fixed. They go away by themselves, and the next case is told
  as new: an expired Git sign-in when you connect that provider again or save a token for it, a failed
  pay-as-you-go payment when the invoice is paid, used-up platform credits when your balance is above
  zero again. A paused schedule goes away when somebody resumes or cancels it. Used-up credits at an AI
  provider have the `×`, because nobody tells Ever Works that you paid there.
- **Empty state** reads _"No new notifications"_.
- **When the list could not be loaded**, a line in the dropdown says so and offers **Try again**. What
  was loaded before stays below it.
- **Credit alerts also toast.** When a new `ai_credits` notification arrives between polls, it
  surfaces as a toast even if you never open the dropdown, so a depleted provider is hard to miss.

### All notifications

**All notifications** (`/notifications`), reached from the foot of the bell's dropdown or from the
command palette, lists everything you were notified about, newest first and 50 at a time.
**Show older** at the end loads the next 50, until the oldest one is on screen.

- **All / Unread / Muted** and the **category** choice narrow the list. Both are part of the address
  (`/notifications?show=unread&category=generation`), so a filtered list can be bookmarked.
- **Muted** lists what arrived while **In-app** was off for its event, and nothing else. These
  notifications are in no other list and never count as unread.
- Each row shows the whole message. The check mark marks it read and leaves you on the page; a click
  on the row follows its action link, as in the bell. `×` dismisses it.
- **Mark all as read** covers all your unread notifications, the ones not loaded yet included.
- When the list cannot be loaded, the page says so and offers **Try again**.

### Types and categories

Every notification carries one **type** (which drives the icon and colour) and one **category**
(which is what mutes and filters operate on).

| Type      | Meaning                                     |
| --------- | ------------------------------------------- |
| `info`    | Informational, no action needed.            |
| `success` | Something finished cleanly.                 |
| `warning` | Attention needed but nothing is broken yet. |
| `error`   | Something failed.                           |

| Category       | What it covers                                                          |
| -------------- | ----------------------------------------------------------------------- |
| `ai_credits`   | Provider credit depletion, provider errors, budget thresholds.          |
| `subscription` | Plan and billing events.                                                |
| `generation`   | Work generation runs and schedules.                                     |
| `system`       | Platform-level notices.                                                 |
| `security`     | Authentication and access alerts.                                       |
| `agent`        | Agent runs, escalations, questions and approvals waiting in your Inbox. |
| `task`         | Task lifecycle, such as "Marie assigned you to …": who did it, by name. |
| `digest`       | Scheduled activity briefings — see [Digests](./digests.md).             |

### The in-app API

Every route is under `/api/notifications` and authenticates with a session token or an
[API key](./api-keys.md).

| Method | Route                             | What it does                                                                                                                                         |
| ------ | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/notifications`              | List. Query: `unreadOnly`, `limit` (default 50, capped at 100), `offset`, `category`, `includeSilent` (default false), `silentOnly` (default false). |
| `GET`  | `/api/notifications/unread-count` | The number behind the badge.                                                                                                                         |
| `GET`  | `/api/notifications/persistent`   | Only the critical, non-dismissible ones.                                                                                                             |
| `POST` | `/api/notifications/:id/read`     | Mark one as read.                                                                                                                                    |
| `POST` | `/api/notifications/read-all`     | Mark everything as read.                                                                                                                             |
| `POST` | `/api/notifications/:id/dismiss`  | Hide one. Persistent notifications cannot be dismissed.                                                                                              |

```bash
# The five newest unread generation notifications
curl "http://localhost:3100/api/notifications?unreadOnly=true&limit=5&category=generation" \
  -H "x-api-key: ew_live_your_key_here"
```

`title`, `message` and `actionLabel` are always in English. `metadata.text` names the sentences they are
and the values in them, for a program that writes them in another language.

Full request and response shapes live in the [Notifications API reference](../api/notifications.md).

### The Novu inbox embed

**Settings → Notifications** can render Novu's own inbox widget above the preferences grid — useful
if you already run Novu as your notification hub and want its stream inside the dashboard.

It is strictly opt-in and **fails closed**: the widget renders nothing unless both halves are
configured, because without the server-side subscriber hash Novu would run in unsecured mode where a
browser could subscribe as another user.

| Variable                       | Side   | Purpose                                                                                    |
| ------------------------------ | ------ | ------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_NOVU_APP_ID`      | Client | Novu application identifier. Without it the widget is a no-op.                             |
| `NOVU_SECRET_KEY`              | Server | Used to compute the HMAC subscriber hash (secured mode). Without it the widget is a no-op. |
| `NEXT_PUBLIC_NOVU_BACKEND_URL` | Client | Point at a self-hosted Novu API instead of the default.                                    |
| `NEXT_PUBLIC_NOVU_SOCKET_URL`  | Client | Point at a self-hosted Novu websocket instead of the default.                              |

The embed is independent of the **Novu channel** described below: the embed _displays_ a Novu
inbox, the channel _delivers_ Ever Works events into a Novu workflow.

## Channels: delivery beyond the dashboard

**Settings → Channels** (`/settings/integrations/channels`) is the registry of places Ever Works can
push a notification. The page lists your channels with **Name**, **Provider**, **Verified**, and a
per-row **Test**, **Edit**, **Pause**, **Recent deliveries** and **Remove**; **Add channel** opens
the wizard. Paused channels stay in the list with a **Paused** badge. A channel whose last message
did not arrive says **Last message failed** under its name. The line **Last message** there says when
the channel was last used, also when the message arrived.

### The five providers

Each provider maps to a plugin under `packages/plugins/<provider>-channel`. The wizard asks for
exactly the fields that plugin validates.

| Provider     | Plugin id          | Shape     | Fields the wizard asks for                                | Notes                                                                                                                                                  |
| ------------ | ------------------ | --------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Discord**  | `discord-channel`  | broadcast | **Webhook URL**                                           | Must be a Discord webhook host (`discord.com`, `discordapp.com`, and the `ptb`/`canary` variants).                                                     |
| **Slack**    | `slack-channel`    | broadcast | **Incoming Webhook URL**                                  | Must start with `https://hooks.slack.com/`.                                                                                                            |
| **Telegram** | `telegram-channel` | direct    | **Bot Token**, **Chat ID**                                | Chat ID may be `@channelname` or the numeric id. Sends through the Telegram Bot API.                                                                   |
| **WhatsApp** | `whatsapp-channel` | direct    | **Access Token**, **Phone Number ID**, **Recipient (to)** | Uses the WhatsApp Cloud API. Phone Number ID must be numeric. Free-form messages are only deliverable within 24 hours of the recipient's last message. |
| **Novu**     | `novu-channel`     | workflow  | **API Key**, **Workflow ID**, **Subscriber ID**           | A meta-router: Ever Works triggers the workflow and Novu fans it out to email, SMS, push or chat.                                                      |

The host allow-lists are not cosmetic — they are what stops a pasted URL from turning the platform
into an outbound request proxy.

### Adding, testing and removing

The **Add channel** dialog is one screen: pick **Provider**, type a **Name**, fill the provider
fields, then **Create channel**. Every field is required; the dialog refuses to submit with a blank
one.

A newly created channel shows **Verified** as `—`. Press **Test** on its row: Ever Works sends
_"Ever Works notification channel test message ✓"_ through the plugin and prints the outcome inline —
`✓ Sent` with the delivery status, or `✗` with the provider's error message. That is the fastest way
to prove a webhook URL or bot token before you subscribe any real event to it.

A test message that the provider accepted turns the `—` into `✓`. The mark says only that: nobody
checks whether a person read the message. It goes away when you change the provider fields, and when
a later test fails. A new name keeps it. So does a failed notification, which **Last message
failed** shows. A channel without the mark works like any other.

**Edit** changes the name and the provider fields, for example after a webhook address was replaced.
A saved token is never shown: leave its field empty to keep it. The event switches of the channel
stay as they are, so nothing has to be set up again.

**Pause** stops all messages to the channel until you press **Resume**. Messages that were due in
the meantime are not sent. A paused channel has no **Test** button.

**Recent deliveries** shows the last 20 attempts, the failed ones first, each with its time and the
reason the provider gave. A failed message is tried again, so one message can appear several times.
Addresses and tokens are taken out of the reason before it is shown.

**Remove** deletes the channel. Subscriptions that referenced it stop resolving to it.

### Limits and delivery mechanics

| Limit                                 | Value            |
| ------------------------------------- | ---------------- |
| Channels per user                     | 50               |
| Size of one channel's provider config | 16 KB serialized |
| Channel creation rate                 | 20 per minute    |
| Channel update rate                   | 30 per minute    |
| Channel ids per event subscription    | 20               |

Delivery details worth knowing:

- **Every attempt is logged.** Each send writes a `notification_channel_delivery_log` row, keyed on
  an idempotency reference so a retried delivery cannot double-post. **Recent deliveries** on the
  channel's row shows the last 20 of them.
- **Retries are asynchronous.** Fanout hands each channel to the Trigger.dev
  `notification-channel-delivery` task, which retries with exponential backoff; a terminal failure
  marks the log row `failed`. A paused channel is not retried. When Trigger.dev is not configured
  (local development), the platform falls back to a synchronous in-process send.
- **One failing channel never blocks the others.** Fanout runs channels in parallel and failures do
  not propagate back to whatever produced the notification.
- **Errors are truncated.** Provider error bodies are capped before they are stored or returned.

### The channels API

| Method   | Route                                       | What it does                                                                                           |
| -------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/notification-channels`                | List your active channels. `?includeDisabled=true` adds the paused ones and the last delivery of each. |
| `POST`   | `/api/notification-channels`                | Create one — `pluginId`, `name`, `targetConfig`.                                                       |
| `PATCH`  | `/api/notification-channels/:id`            | Rename, re-target, or set `disabled`.                                                                  |
| `DELETE` | `/api/notification-channels/:id`            | Remove it.                                                                                             |
| `POST`   | `/api/notification-channels/:id/test`       | Send the test message. `verified` says whether the channel carries the mark afterwards.                |
| `GET`    | `/api/notification-channels/:id/deliveries` | List the last 20 delivery attempts, newest first.                                                      |

```bash
# Add a Slack channel and immediately test it
CHANNEL=$(curl -s -X POST http://localhost:3100/api/notification-channels \
  -H "x-api-key: ew_live_your_key_here" \
  -H "Content-Type: application/json" \
  -d '{
    "pluginId": "slack-channel",
    "name": "Ops alerts",
    "targetConfig": { "webhookUrl": "https://hooks.slack.com/services/T000/B000/XXXX" }
  }' | jq -r '.channel.id')

curl -X POST "http://localhost:3100/api/notification-channels/$CHANNEL/test" \
  -H "x-api-key: ew_live_your_key_here"
```

Channel plugins are ordinary plugins: they are enabled and configured through the plugin system like
any other. See [Plugins](./plugins.md) and the [Plugin System](../plugin-system/index.md) for how
plugin settings, secrets and enablement work.

:::note Provider delivery-event webhook
Each channel plugin has a public callback at `POST /api/notification-channels/events/:pluginId` for
providers that report delivery events. In this version it only acknowledges the request so the
provider stops retrying — signature verification, and therefore acting on the payload, is still to
come. Nothing you configure depends on it.
:::

## Agents can post to a channel

An [Agent](./agents.md) can ping you directly through a channel with the **`notifyChannel`** tool:

| Parameter   | Type   | Meaning                                              |
| ----------- | ------ | ---------------------------------------------------- |
| `channelId` | string | The id of one of your enabled notification channels. |
| `text`      | string | Plain-text message body.                             |

The tool is only offered to an Agent whose permission set has **`canCallExternalTools`** enabled, and
only when the channel facade is wired. At invoke time the platform rejects an unknown, disabled, or
someone else's channel id, so an Agent cannot reach a channel you do not own.

Use it for ad-hoc, proactive status pings — _"the deploy is green, here is the URL"_. For anything
that is a recurring, structured event, prefer letting the subscription fanout handle delivery so the
user's own preferences, mutes and quiet hours still apply.

## Email: the built-in target

Email needs no channel: it is built in, like in-app, and it is never a row on **Settings → Channels**.
It always goes to your own account's address, through the same mail the platform uses for password
resets, so there is nothing to connect.

Two things must be true, or the **Email** column on **Settings → Notifications** is greyed out:

| The column says                      | Why                                                                  | What to do                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Not configured on this workspace** | The installation sends no mail: `MAILER_PROVIDER` is unset or `none` | The operator sets `MAILER_PROVIDER` (see [Environment Variables](../environment-variables.md)) |
| **Not verified**                     | Your account's email address is not verified                         | Press **Verify now →**, which opens your profile settings                                      |

To get an event by email, turn on its **Email** switch in the grid. From a script, put `"email"` in
the `channelIds` of that event (see [The preferences API](#the-preferences-api)). A category mute
drops the email, and quiet hours hold a non-urgent email until the window ends, as for any channel
other than in-app.

To check that email reaches you, press **Send yourself a test email** under the grid. One message
goes to your account's address through the same sender as a real notification, and the page then says
**Sent. Check** with the address, or why it could not be sent. You can send 3 in 10 minutes. The link is not
shown when the installation sends no mail or your account has no address, such as a temporary one.

With no choice of your own, these events email you as well as landing in the bell:
`ai_credits_depleted`, `git_auth_expired`, `agent_run_escalated`,
`inbox_question`, `inbox_approval_requested`, `inbox_escalation`, `fleet_session_needs_you`,
`credits_balance_exhausted`, `payg_cap_100`, `payg_past_due` and `digest_ready`.

Budget alerts (`budget_threshold_warning`, `budget_threshold_reached`) are the exception: their
email follows **Email me budget alerts** under **Budget alert emails** in your profile settings,
so you never get the same alert twice.

Each email's subject is `[<app name>] <title>`. When the notification points at a page, its button opens that page in the web app,
and every email links to **Settings → Notifications**. The email is written in the language you chose for Ever Works, and so are the
title and message of the notifications that [the bell](#in-app-the-bell) writes in your language. Messages to your chat channels
use the same language.

## Event subscriptions: which event goes where

:::info The preferences grid saves as you go
**Settings → Notifications** (`/settings/notifications`) renders the full event × channel matrix:
every registered event type as a row, and `In-app`, `Email` and each of your channels as columns
(extra channels go into an overflow picker). Each switch saves on its own. The page also has
**Reset to recommended**, quiet hours and **Unmute**. The REST API documented below does the same
from a script, and the grid is the fastest way to see the exact event keys and channel ids it needs.
:::

### How the platform resolves channels for an event

For a given `(user, event type)` the resolver takes the **first** of these that yields channels:

1. Your **subscription row** for that event type.
2. Your organization's **default channel map** — applied only when your tenant owns exactly one
   organization, since a background fanout has no "active organization" signal.
3. The event type's own **`defaultChannels`** (`["in-app"]` or `["in-app", "email"]`, depending on the event: see the table below).
   An empty list means the event is off until you, or your organization, switch it on.
4. **`["in-app"]`** as the final fallback.

Then two filters run:

- **Category mute** — an active mute on the event's category drops every non-in-app channel. The
  in-app row is still written so you can review it later.
- **Quiet hours** — for a **non-urgent** event fired inside your window, non-in-app channels move to
  a deferred set with a `deferUntil` of the end of the window, and are enqueued with that delay.
  Urgent events ignore quiet hours, except the ones that need your opt-in (see above).

Organization defaults are read by the resolver but have **no UI and no REST endpoint** in this
version — the map exists in the database for operators who seed it directly.

### The preferences API

| Method   | Route                                            | What it does                                                                                                   |
| -------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/notifications/event-types`                 | The whole event registry — key, category, title, description, `urgent`, `defaultChannels`.                     |
| `GET`    | `/api/notifications/preferences`                 | Your subscriptions, quiet-hours row, and **active** mutes.                                                     |
| `PUT`    | `/api/notifications/preferences/event/:eventKey` | Set the channel list for one event type.                                                                       |
| `PUT`    | `/api/notifications/preferences/quiet-hours`     | Set or clear the window and timezone.                                                                          |
| `POST`   | `/api/notifications/preferences/mute`            | Mute a category, optionally until a timestamp.                                                                 |
| `DELETE` | `/api/notifications/preferences/mute/:category`  | Unmute a category (returns `204`).                                                                             |
| `GET`    | `/api/notifications/matrix`                      | What the Settings grid reads: every event with its delivery targets, quiet hours and mutes in one call.        |
| `PUT`    | `/api/notifications/matrix/event/:eventKey`      | What a grid switch saves: the complete list of delivery targets for one event.                                 |
| `POST`   | `/api/notifications/matrix/reset`                | **Reset to recommended**: put your choices back to the defaults, optionally for some `eventKeys` only.         |
| `POST`   | `/api/notifications/test-email`                  | Send one test email to your own address. Answers `status`, `address` and `error`; `429` after 3 in 10 minutes. |

```bash
# 1. See what you can subscribe to
curl http://localhost:3100/api/notifications/event-types \
  -H "x-api-key: ew_live_your_key_here"

# 2. Route "generation failed" to in-app plus one channel
curl -X PUT http://localhost:3100/api/notifications/preferences/event/generation_error \
  -H "x-api-key: ew_live_your_key_here" \
  -H "Content-Type: application/json" \
  -d '{ "channelIds": ["in-app", "3f7c…-your-channel-uuid"] }'

# 3. Nothing external between 22:00 and 07:00 Kyiv time
curl -X PUT http://localhost:3100/api/notifications/preferences/quiet-hours \
  -H "x-api-key: ew_live_your_key_here" \
  -H "Content-Type: application/json" \
  -d '{ "quietHoursStart": "22:00", "quietHoursEnd": "07:00", "timezone": "Europe/Kyiv" }'

# 4. Silence billing chatter for a week
curl -X POST http://localhost:3100/api/notifications/preferences/mute \
  -H "x-api-key: ew_live_your_key_here" \
  -H "Content-Type: application/json" \
  -d '{ "category": "subscription", "mutedUntil": "2026-09-10T00:00:00Z" }'
```

### Validation rules that will bite you

| Rule                                                                            | What happens otherwise                                  |
| ------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `eventKey` must already exist in the registry                                   | `400 Unknown notification event type: …`                |
| Every `channelIds` entry must be `in-app`, `email` or a channel **you own**     | `400 Unknown or unauthorized notification channel: …`   |
| At most 20 channel ids per subscription (duplicates are collapsed first)        | `400 Too many notification channels`                    |
| Quiet-hours times must be `HH:mm` or `HH:mm:ss`                                 | `400 … must be in HH:mm format`                         |
| The timezone must be a real IANA zone (`UTC` and `GMT` are explicitly accepted) | `400 timezone must be a valid IANA timezone identifier` |
| `category` must be one of the categories listed above                           | `400 category must be one of: …`                        |

Two behaviours are easy to misread:

- A **`PUT`** to `quiet-hours` with an empty body `{}` **clears** the window — absent fields are
  written as `null`, the row itself is kept.
- `GET /preferences` returns only **active** mutes. A mute whose `mutedUntil` is in the past is still
  a row in the database but is filtered out of the view (and out of resolution).

A window where `start` is later than `end` is read as crossing midnight — `22:00 → 07:00` is the
night, not an empty range. A window where start equals end never matches.

## What triggers a notification

These are the core event types seeded into the registry. `Urgent` events bypass quiet hours;
`Default` is where they go when you have expressed no preference.

| Event key                      | Category       | Title                        | Urgent | Default           |
| ------------------------------ | -------------- | ---------------------------- | ------ | ----------------- |
| `ai_credits_depleted`          | `ai_credits`   | AI credits depleted          | Yes    | `in-app`, `email` |
| `ai_provider_error`            | `ai_credits`   | AI provider error            | No     | `in-app`          |
| `generation_error`             | `generation`   | Generation failed            | No     | `in-app`          |
| `schedule_paused`              | `generation`   | Schedule paused              | No     | `in-app`          |
| `git_auth_expired`             | `integrations` | Git authentication expired   | Yes    | `in-app`, `email` |
| `work_generation_finished`     | `generation`   | Work generation finished     | No     | off               |
| `work_published`               | `generation`   | Work published               | No     | `in-app`          |
| `agent_task_completed`         | `agent`        | Agent task completed         | No     | `in-app`          |
| `agent_task_failed`            | `agent`        | Agent task failed            | No     | `in-app`          |
| `agent_inbound_email_received` | `agent`        | Agent received inbound email | No     | `in-app`          |
| `mission_completed`            | `system`       | Mission completed            | No     | `in-app`          |
| `mission_blocked`              | `system`       | Mission blocked              | Yes    | `in-app`          |

`generation_error` covers every generation, import and scheduled source update that stops on an error,
also when the background worker died and the run was closed later. It names the Work and links to it;
the error itself is on the Work. Used-up AI credits, an AI provider error and an expired Git sign-in keep
their own notifications. When the AI provider only limits how often it can be asked, the notification says
so: try again in a few minutes, nothing has to be bought. A run you cancelled says nothing. While the same Work keeps failing you are
told once: again after you dismissed the notification, or after a run that worked in between. An account
problem names its cause, and comes through even while a notification without a cause is still open.

What can happen again is told again after you dismissed the notification: `budget_threshold_warning` and
`budget_threshold_reached` once in each month and for each new amount of the cap,
`schedule_paused` for each new pause, and
`ai_provider_error` and `ai_credits_depleted` at the earliest a day after the last one, so that a provider that fails on every call
does not send an e-mail each time. While the notification is still open, the same thing is not told twice.

`work_generation_finished` and `agent_run_finished` are **off** until you switch on In-app, Email or one
of your channels for them in **Settings → Notifications**. Until then they write nothing, not even in
the bell: the same runs are already in the Live Feed and on the Work or Agent. The Agent event covers
runs an Agent works on by itself; its answers in a chat stay in that chat. A run that ends with a question
for you is not finished: you get the question (`inbox_question`), and `agent_run_finished` when the run
that takes your answer is done.

`work_published` comes once for each deployment, when the site of a Work is live, and names its address.
The owner of the Work gets it, and the person who started the deployment. A preview says nothing, and
neither does an automatic redeploy (new data, a schedule, a template update) of a site that was live
before.

`agent_task_completed` comes when an Agent moves a Task to In review or Done. It goes to the owner of the
Task, once per run. A Task you accept yourself says nothing, and neither does one that is done because
its pull request was merged. A run that made this notification does not make `agent_run_finished` as well.

`agent_task_failed` comes when the last attempt of an Agent on a Task ended in an error. It gives the
reason in a few words, such as a used-up budget or a run that could not be started; the full error is on
the run. A run on one of your own computers files an [Inbox](./inbox.md) notice instead. Answers in the
chat of a Task, reviews by an Agent and runs one Agent hands to another are not part of this event.

`agent_inbound_email_received` comes when an email for one of your Agents is stored. It names the Agent and
the address of the sender, never the subject or the text. An email from a sender who is not trusted
already files an Inbox notice, so you are not told twice.

`mission_completed` comes when an integration completes one of your Missions. Completing it yourself says
nothing.

`mission_blocked` comes when a failed run sets a Mission to Failed. Its schedule does nothing more until
you resume it, so it is an urgent event. Email is off for it until you switch it on.

`git_auth_expired` is registered under `integrations`, while its in-app notification is filed under `security`. To mute it, mute `security`: that mute applies to the event under either name. `integrations` itself is not a category you can mute.

The registry is not frozen at those twelve. Two more sources top it up, which is why
`GET /api/notifications/event-types` is the authoritative list for your installation:

- **Boot-time registration.** The platform re-registers the core set at startup — that path also
  carries the attention-surface and Inbox events: `agent_run_finished`,
  `agent_run_queued_too_long`, `agent_run_escalated` ("Agent needs a decision"), `inbox_question`
  (urgent), `inbox_approval_requested`, `inbox_escalation`, `inbox_notice`, and
  `fleet_runner_fallback`, plus `fleet_session_needs_you`, `fleet_session_finished`,
  `fleet_session_failed`, `budget_threshold_warning`, `budget_threshold_reached`,
  `ever_platform_install_request`, `shared_view_first_view`, `task_schedule_failing` (a
  [recurring Task](./recurring-tasks.md#when-it-keeps-failing) failed twice in a row, or was paused
  after five failures in a row), and `goal_check_failing` (three checks of a
  [Goal](./goals.md) in a row could not read its number). See [Inbox](./inbox.md) for the surface those land on.
- **Plugins.** A plugin can declare its own notification events in its manifest; they are registered
  at plugin load under a namespaced `<pluginId>:<key>` so they can never collide with a core key.

Boot-time registration also covers `credits_balance_exhausted`, the pay-as-you-go cap thresholds
(`payg_cap_80`, `payg_cap_100`), `payg_past_due`, `digest_ready` and `memory_consolidation_ready`. An event
key with no registry row still produces an in-app notification and simply resolves to in-app only.

## Other ways things reach you

Notifications are not the only outbound path, and picking the right one saves noise:

| You want…                                          | Use…                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| A ping the moment something happens                | A **notification channel** subscribed to that event.                        |
| One scheduled summary instead of a stream of pings | **[Digests](./digests.md)** — Settings → Digest, personal and organization. |
| A machine-readable POST into your own system       | **[Outbound webhooks](../advanced/webhook-system.md)**.                     |
| An agent to reply in an email thread               | **[Agent Email & Inboxes](./agent-email.md)**.                              |
| A place to answer an agent's blocking question     | **[Inbox](./inbox.md)**.                                                    |

## How to: from zero to a Slack ping

1. **Create the destination in the provider.** For Slack or Discord, create an incoming webhook and
   copy its URL. For Telegram, create a bot with BotFather and note the token plus the chat id. For
   WhatsApp, get the Cloud API access token, phone number id, and the recipient number.
2. **Add the channel.** Dashboard → **Settings** → **Channels** → **Add channel**. Pick the
   provider, name it something you will recognise in a subscription (`Ops alerts`), paste the
   fields, then **Create channel**.
3. **Test it.** Press **Test** on the new row and confirm the message arrives in the destination.
   Fix the URL or token before going further — a channel that fails the test will fail every real
   delivery too.
4. **Find the channel id.** `GET /api/notification-channels` returns it, or read it off the column
   header in the matrix at **Settings → Notifications**.
5. **Find the event key.** `GET /api/notifications/event-types`, or read the row titles in the same
   matrix.
6. **Subscribe the event.** `PUT /api/notifications/preferences/event/<eventKey>` with
   `{"channelIds": ["in-app", "<channel-id>"]}`, or switch the channel on for that event in the
   matrix. Keep `in-app` in the list: without it the event is written silently and stays out of the
   bell.
7. **Set quiet hours** (optional). `PUT /api/notifications/preferences/quiet-hours`. Non-urgent
   events fired inside the window will arrive when it closes.
8. **Verify end to end.** Trigger the real event — for `generation_error`, for instance, run a
   generation you expect to fail — and confirm both the bell entry and the channel message.

## Troubleshooting

| Symptom                                                | Likely cause                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Test** succeeds but real events never arrive         | The event is not subscribed to that channel. Defaults never include a chat channel: they are `in-app`, plus `email` for some events. |
| Nothing external arrives at night, everything at 07:00 | Quiet hours are deferring non-urgent events, which is what they are for.                                                             |
| Nothing external arrives at all, bell still fills      | An active category mute. Check `GET /api/notifications/preferences` and unmute the category.                                         |
| `400` when subscribing a channel id                    | The id is not one of yours, or the channel was removed. Re-list `GET /api/notification-channels`.                                    |
| Switches at Settings → Notifications do not stick      | Each switch saves on its own. Reload the page, then compare with `GET /api/notifications/preferences`.                               |
| The Novu widget never appears                          | Both `NEXT_PUBLIC_NOVU_APP_ID` and the server-side `NOVU_SECRET_KEY` must be set; it fails closed.                                   |
| The bell badge lags behind                             | It polls every 30 seconds. Reopen the dropdown to force a fresh load.                                                                |

## See also

- [Inbox](./inbox.md) · [Digests](./digests.md) · [Agent Email & Inboxes](./agent-email.md)
- [Agents (Your AI Employees)](./agents.md) · [Plugins](./plugins.md) · [Settings Map](./settings-map.md)
- [Budgets & Usage](./budgets-and-usage.md) — the source of most `ai_credits` alerts
- [Outbound Webhooks](../advanced/webhook-system.md) · [Plugin System](../plugin-system/index.md)
- API reference: [Notifications](../api/notifications.md)
