# @ever-works/notion-connector-plugin

First-party **Notion connector** for the Ever Works platform (Wave 8), built on
the official [`@notionhq/client`](https://www.npmjs.com/package/@notionhq/client).

Capabilities: `connector`, `connector-notion`, `event-source`.

## What it does

- **Outbound** — `send()` appends a comment to a Notion page
  (`targetConfig.pageId` / `defaultPageId`), idempotent on `messageRef`.
  Integration tokens without comment capabilities fail with a clear,
  actionable error (grant "Insert comments" and share the page).
- **Event source** — `pullEvents()` sweeps pages created/edited since the
  platform watermark — per configured database, source by source (Notion
  API 2025-09-03: `databases.retrieve` lists its data sources, then
  `dataSources.query` with a server-side `last_edited_time` filter) or
  workspace-wide (`search`,
  newest-first with client-side windowing) — normalized into
  `IngestedEventEnvelope`s (`notion.page`) for the event-ingest spine. Each
  envelope carries the page URL as `sourceUrl` so Memory/Activity rows link
  back to the origin.
  A configured database or data source Notion refuses (not shared with the
  integration, or gone) is left out with one warning in the log per sweep, as
  long as the sweep reads at least one configured database. Edits made in a
  database that was left out are not read later, once the window has moved on:
  share every configured database with the integration before adding it.
  The same holds when a database stops being shared in the middle of a long
  sweep, even the only configured one: the pages read before that are kept,
  the pull ends without an error, and the rest of that window is not read
  later. Share it again, then run a backfill over that window.
  When none of the configured databases can be read, the pull fails and the
  same window is read again on the next pull, so nothing is lost while the
  databases are not shared yet. Any other failure (a refused token, a rate
  limit, an outage) also fails the pull, which is tried again over the same
  window.
- **Opt-in historical backfill** — `backfillDays` (default `0` = off, max 90)
  widens the FIRST pull's window only, bounded to
  `NOTION_BACKFILL_MAX_PAGES` result pages per phase.

- **Historical backfill (`backfill()` capability method)** — the optional
  `backfill()` method on the `event-source` capability runs the same sweep
  out-of-band over an EXPLICIT window, so history can be imported at any time
  instead of only as a side effect of the first pull's `backfillDays`. One call
  fetches one page and hands back a cursor, and the caller decides how many
  pages it asks for. A person starts it with **Bring in older items** in the
  connector's settings. Re-delivery is free — the ingest pipeline dedupes on
  `(source, sourceEventId)`.

## Settings

| Key             | Notes                                                         |
| --------------- | ------------------------------------------------------------- |
| `apiKey`        | Notion integration token — secret, env `NOTION_API_KEY`.      |
| `databaseIds`   | Optional comma-separated database filter (search when empty). |
| `backfillDays`  | Opt-in first-pull history window (0 = off, max 90).           |
| `defaultPageId` | Default page for outbound comments.                           |

## Testing

Hermetic Vitest suite (`pnpm test`) — the SDK client is stubbed through the
`createClient` seam; no network calls.
