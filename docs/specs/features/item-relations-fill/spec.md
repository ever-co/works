# Feature Specification: Item Relations Fill

**Feature ID**: `item-relations-fill`
**Status**: `Implemented`
**Created**: 2026-12-07
**Last updated**: 2026-12-22
**Owner**: Ever Works Team

---

## 1. Overview

A generation run writes `relations` on the items it generates
([`item-relations`](../item-relations/spec.md)), but the items of a Work
generated before that never get any unless they are regenerated. The
relations fill adds them without a regeneration: for each selected item it
reads the item's own page (its `source_url`), asks the Work's AI provider
which links to other products that page states, and writes the answer into
the item's YAML through the same normalize and merge path a generation run
uses. Nothing else in the item changes.

The fill is started on demand from the API (`POST /api/works/:id/fill-relations`)
and runs in the background; the Work's activity log records its start and
its result.

## 2. User Scenarios

### 2.1 Primary scenarios

- **Given** a directory of 90 workflow tools generated last month, none with
  relations, **when** an editor starts a fill with an empty body, **then**
  each item's page is read, Flowpilot's page saying "the open-source
  alternative to Relaybox" gives Flowpilot
  `{ type: open_source_alternative_to, name: Relaybox, url: https://relaybox.example }`,
  and the changed YAML files are committed to the data repository's default
  branch. The activity log then reads "Added 41 relations to 23 items;
  90 items read".
- **Given** Taskloom is also an item of the directory, **when** Flowpilot's
  page says it integrates with Taskloom, **then** the relation points at the
  item (`item: taskloom`), so the template links the two item pages.
- **Given** a maintainer wrote two relations on Relaybox by hand, **when** a
  fill runs in `all` mode, **then** those two stay exactly as written and new
  ones are added after them, 20 in all at most.
- **Given** an editor wants to try the fill on a few items first, **when**
  the body is `{ "item_slugs": ["flowpilot", "taskloom"] }` or
  `{ "limit": 10 }`, **then** only those items are read.

### 2.2 Edge cases & failures

- **Given** an item's page cannot be read (the site is down, the page is
  empty), **when** the fill reaches it, **then** the model is not asked and
  the item is left as it is: no page, no relations.
- **Given** the model's answer for one item fails, **when** the fill goes on,
  **then** the other items are still read and written.
- **Given** no page of a whole batch of 100 items can be read (the content
  extractor or the AI provider is down, or the budget is spent), **when** that
  batch ends, **then** the fill commits what it found and stops, and the
  activity log says it stopped early.
- **Given** an editor changes Flowpilot's description while the fill reads
  pages, **when** the batch is written, **then** the new description stays and
  Flowpilot still gets its relations.
- **Given** a fill is already running for the Work, or the Work is
  generating, **when** another fill is asked for, **then** it is refused with
  409 and nothing starts.
- **Given** a Repository Work or an App Work, **when** a fill is asked for,
  **then** it is refused with 400, as the source check and comparisons are.

## 3. Functional Requirements

- **FR-1** `POST /api/works/:id/fill-relations` MUST require edit access to
  the Work (owner or editor), refuse a Repository Work and an App Work, a
  Work whose generation is in progress, a Work whose relations are already
  being filled, and a server with no AI provider loaded, then answer 202
  `{ status: "started", message }` and run the fill in the background.
- **FR-2** The body MAY name `item_slugs` (at most 1,000, the slug character
  set only), `mode` (`missing`, the default, reads only items with no
  relations; `all` also reads items that have fewer than 20) and `limit` (1
  to 10,000). An item is read only when it has a slug and an `http`/`https`
  `source_url`. An empty or `null` `relations` value counts as no relations
  yet; any other value that is not a list is never read or rewritten.
- **FR-3** Items MUST be read in slug order, at most 4 at a time, from a
  fresh clone of the data repository in a working copy of the fill's own
  (`work:<id>:relations-fill`), removed when the fill ends.
- **FR-4** The model MUST be asked only about the item's own page, with the
  page text fenced as untrusted data, for the seven v1 types and only for
  links the page states in words; the item's name, description and address
  go into the prompt on one line each.
- **FR-5** Each answer MUST go through `mergeItemRelations`: existing
  relations kept as written, new ones normalized (type, target resolved to
  an item of the Work by slug or name, `http`/`https` URL only next to a
  name, no relation to the item itself, no duplicate), 20 per item at most.
  An entry of the answer without a type or a name is dropped on its own; the
  other entries are still added. An item the answer adds nothing to is not
  written.
- **FR-6** Changed items MUST be committed and pushed after each batch of
  100 items read (`chore: add relations to N items`), with the Work's usual
  committer, so a long fill keeps what it found. The working copy is brought
  up to date right before the items are written, and the relations are merged
  into the item as it is then: an edit made while the pages were read stays,
  and a removed item stays removed. A push refused because somebody else
  pushed first is tried again on a fresh clone, three times in all.
- **FR-7** One fill per Work at a time, across API replicas: the fill holds
  the `item-relations-fill:<workId>` lock in `cache_entries` while it runs.
- **FR-8** The activity log MUST record the start, the result (relations
  added, items changed, read and not read, stopped early) or the failure. It
  is one entry: the end of the run closes the entry of its start.

## 4. Non-Functional Requirements

- **Performance**: one page read and one AI call per selected item, 4 at a
  time; a push per batch of 100 items read, not per item, so the site is not
  rebuilt once per item.
- **Security**: page text and the item's own fields come from outside, so
  they are fenced and stripped of chat-template markers; slugs in the body
  are checked against the slug character set; the job runs with the
  requesting user's access and AI budget.
- **Compatibility**: additive only. A new route and a new service; no
  database change, no change to generation runs, imports or templates.

## 5. Key Entities & Domain Concepts

| Entity / concept           | Description                                                         |
| -------------------------- | ------------------------------------------------------------------- |
| `ItemRelationsFillService` | Checks access, holds the lock, clones, reads pages, writes, commits |
| `selectItemsToFill`        | The items a run reads: mode, item slugs, limit, slug order          |
| `RELATIONS_FILL_PROMPT`    | The one-page prompt: seven types, "never guess"                     |
| `addFoundRelations`        | `mergeItemRelations` on one item, and how many relations it added   |

## 6. Out of Scope

- Running the fill with the scheduled update. A scheduled update already
  regenerates items, and a regenerated item gets relations from the
  generation run itself (`item-relations`, FR-4). A setting to also fill the
  items it does not regenerate can come later.
- A dashboard button and an MCP tool; this spec covers the API route only.
- Reading pages other than the item's own (its docs, its repository) or the
  related product's page.
- Remembering which items were already read: a later `missing` run reads
  again the items where nothing was found.

## 7. Acceptance Criteria

- [x] A started fill adds the relations an item's page states and commits
      them to the data repository.
- [x] Existing relations stay as written; a fill only adds, 20 at most.
- [x] An unreadable page is never sent to the model; one failed answer does
      not stop the others; a fully failed batch stops the run.
- [x] A second fill, a generating Work, a Repository or App Work and a server
      without AI are refused before anything starts.
- [x] Tests: `item-relations-fill.spec.ts` (selection, merge, prompt),
      `item-relations-fill.service.spec.ts` (run, commit, lock, activity log),
      `dto.spec.ts` (body), `works.controller.fill-relations.spec.ts` (route).

## 8. Open Questions

_None._

## 9. Constitution Gates

- [x] **I**: no new integration; the Work's own AI provider and content
      extractor read the pages.
- [x] **II**: N/A, no cross-plugin resolution changes.
- [x] **III**: the data repository's YAML stays the source of truth.
- [x] **IV**: long-running work runs in the background under a per-Work
      lock and saves its progress per batch.
- [x] **V**: N/A, no database change (the lock reuses `cache_entries`).
- [x] **VI**: unit tests listed above.
- [x] **VII**: N/A, no secrets.
- [x] **VIII**: N/A.
- [x] **IX**: behaviour-first.
- [x] **X**: additive; nothing existing changes.

## 10. References

- Related: [`item-relations/spec.md`](../item-relations/spec.md),
  [`item-source-validation/spec.md`](../item-source-validation/spec.md)
- Implementation: `packages/agent/src/generators/data-generator/item-relations-fill.ts`,
  `packages/agent/src/services/item-relations-fill.service.ts`,
  `packages/agent/src/items-generator/dto/fill-item-relations.dto.ts` and the
  `fill-relations` route in `apps/api/src/works/works.controller.ts`
