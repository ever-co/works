# Feature Specification: Item Relations

**Feature ID**: `item-relations`
**Status**: `Implemented`
**Created**: 2026-12-07
**Last updated**: 2026-12-07
**Owner**: Ever Works Team

---

## 1. Overview

An item of a directory can say how it relates to other products: it is an
alternative to one, integrates with another, is built on a third. The
relations live in the item's own YAML (`data/<slug>/<slug>.yml`) as an
optional `relations` list, which the directory templates render on the item
page and on `/alternatives/<target>` pages. The data contract and the
rendering are spec `070-item-relations` of `ever-works/directory-web-template`
(`docs/spec/070-item-relations/spec.md`).

This spec covers the platform side: the item type carries the field, a
generation run asks the pipeline for relations it can check, writes the
well-formed ones, and never removes relations an item already has.

## 2. User Scenarios

### 2.1 Primary scenarios

- **Given** a directory of workflow tools, **when** a generation run
  researches Flowpilot and its website says it is "the open-source
  alternative to Relaybox", **then** Flowpilot's YAML gets
  `relations: [{ type: open_source_alternative_to, name: Relaybox, url: https://relaybox.example }]`.
- **Given** Taskloom is also an item of the directory, **when** the
  generated Flowpilot says it integrates with Taskloom, **then** the
  relation is written as `{ type: integrates_with, item: taskloom }`, so the
  template links the two item pages.
- **Given** a maintainer added a relation to an item's YAML by hand,
  **when** a later run regenerates that item, **then** the relation is
  still there, exactly as written, and new relations are added after it.

### 2.2 Edge cases & failures

- **Given** the pipeline returns no relations for an item, **when** the
  item is written, **then** its YAML has no `relations` key (never an empty
  list), so it is written as before this feature.
- **Given** a generated relation names an item slug the directory does not
  have, **when** it is written, **then** it falls back to its `name` (an
  outside product), or is dropped when it has no `name`.
- **Given** a generated relation points at the item itself, repeats a
  relation the item already has, has no `type`, or carries a
  `javascript:` URL, **when** it is written, **then** the relation (or only
  the URL) is dropped and the item is still written.

## 3. Functional Requirements

- **FR-1** `ItemData` MUST carry an optional `relations` list of
  `ItemRelation` (`type`, and `item` or `name`, optional `url`).
- **FR-2** The item schema every prompt-driven pipeline reads
  (`ITEM_SCHEMA_PROMPT_TEXT`) MUST describe `relations` as optional, list
  the seven v1 types (`alternative_to`, `open_source_alternative_to`,
  `competitor_of`, `integrates_with`, `built_on`, `fork_of`, `replaces`) and
  ask for relations only when the product's own site, docs or repository
  state them.
- **FR-3** The CLI pipelines' system prompt MUST tell the agent where the
  slugs an `item` relation may use come from (`_meta/existing-items.jsonl`
  and the items it creates), and that an item it relates to sets its `slug`
  to its file name. The Codex pipeline, which has its own system prompt,
  MUST say the same.
- **FR-4** Before a generated item is written, its relations MUST be
  normalized: the type is read case-insensitively, with spaces, hyphens and
  camelCase as `_`, and MUST be one of the seven v1 types; an `item` (slug or name) MUST resolve to an item the Work has after
  the run, else the entry keeps only its `name`, or is dropped without one; a
  `url` is kept only for `http`/`https` and only next to a `name`; a
  relation to the item itself and a second relation with the same type and
  target are dropped; at most 20 relations per item.
- **FR-5** Relations an item's YAML already has MUST be kept as written
  (unknown keys included) when an update run regenerates that item; a run
  only adds relations, up to 20 in all, and never drops an existing one. A
  recreate run starts from nothing, as it does for every other field.
- **FR-6** An item that has no relations MUST be written without a
  `relations` key, including one whose YAML has an empty or null
  `relations`.
- **FR-7** Imports and syncs from another data repository MUST carry
  `relations` through unchanged.
- **FR-8** An item that a CSV / Excel import updates MUST keep the relations
  its YAML has: the file has no relations column.

## 4. Non-Functional Requirements

- **Performance**: no extra AI call or network request: relations come
  with the item the pipeline already generates, and normalization is a
  local pass over the run's items.
- **Security**: relations are model output from researched web pages, so
  only `http`/`https` URLs are written and every string is length-capped.
- **Compatibility**: additive only. Items, pipelines and templates that
  know nothing of `relations` behave as before.

## 5. Key Entities & Domain Concepts

| Entity / concept       | Description                                                                       |
| ---------------------- | --------------------------------------------------------------------------------- |
| `ItemRelation`         | `{ type, item?, name?, url? }` in `packages/contracts/src/item/item.types.ts`     |
| Relation target        | An item of the same Work (`item`, its slug) or an outside product (`name`, `url`) |
| `mergeItemRelations`   | Keeps the YAML's relations as written, then adds the normalized generated ones    |
| `indexRelationTargets` | The Work's items by slug and by slugified name, built once per run                |

## 6. Out of Scope

- Filling relations for the items of an existing Work without regenerating
  them (a dedicated job, see Open Questions).
- Editing relations from the dashboard or the update-item API, and a
  relations column in the CSV / Excel import and export.
- The standard pipeline: it does not open each product's own site, so it
  is not asked for relations. Its items get relations only by hand.
- Pipelines whose result parser rebuilds items from a fixed field list
  (`claude-managed-agent` and the workflow-automation pipelines) drop the
  field; existing relations still survive their runs (FR-5).
- Rendering: the directory templates own it.

## 7. Acceptance Criteria

- [x] A generated relation to an item of the Work is written with its slug.
- [x] A generated relation to an unknown slug falls back to its name or is
      dropped.
- [x] Self, duplicate, typeless and non-http(s) entries are dropped or
      trimmed.
- [x] An item's existing relations survive a regeneration as written.
- [x] An item without relations is written without the key.
- [x] An item a CSV / Excel import updates keeps its relations.
- [x] Tests: `item-relations.spec.ts` (normalizer),
      `data-generator.relations.spec.ts` (a run on a real data repository).

## 8. Open Questions

_None._ A later "fill relations" job for an existing Work would run one agent
pass per item that reads the product's own site and adds relations through
the same merge (FR-4, FR-5), on demand or with the scheduled update.

## 9. Constitution Gates

- [x] **I**: no new integration; the pipelines' own research fills the field.
- [x] **II**: N/A, no cross-plugin resolution changes.
- [x] **III**: the data repository's YAML stays the source of truth.
- [x] **IV**: N/A, no new long-running work.
- [x] **V**: N/A, no database change.
- [x] **VI**: unit and end-to-end tests listed above.
- [x] **VII**: N/A, no secrets.
- [x] **VIII**: N/A.
- [x] **IX**: behaviour-first.
- [x] **X**: the field is optional and additive.

## 10. References

- Template contract: spec `070-item-relations` in
  `ever-works/directory-web-template` (`docs/spec/070-item-relations/spec.md`)
- Related: [`data-generator/spec.md`](../data-generator/spec.md)
- Implementation:
    - `packages/agent/src/generators/data-generator/item-relations.ts`
    - `packages/plugin/src/pipeline/item-schema.ts`
    - `packages/plugin/src/cli-pipeline/prompts.ts`
    - `packages/plugins/codex/src/prompt/system-prompt.ts`
