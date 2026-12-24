import type { ItemData, ItemRelation } from '@ever-works/contracts';
import { slugifyText } from '../../utils/text.utils';

/**
 * Item relations as the platform writes them into an item's YAML (`relations`,
 * spec `070-item-relations` of the directory template): a `type` and a target,
 * either `item`, the slug of an item of the same Work, or `name` (with an
 * optional `url`), a product outside it.
 *
 * A pipeline's relations are model output, so each one is checked before it
 * is written: the type is read as the templates read it (`Alternative To`,
 * `alternative-to` = `alternative_to`) and must be one of the seven the
 * templates name, an `item` must name an item of the Work (by slug or by
 * name), an unknown `item` falls back to its `name` or is dropped, a `url` is
 * kept only for http(s), and a relation to the item itself or seen twice is
 * dropped. Relations already in the item's YAML are
 * kept exactly as written: a run only adds to them.
 */

/** The most relations a generation run leaves on one item. */
export const MAX_ITEM_RELATIONS = 20;

const RELATION_TYPE_MAX_LENGTH = 48;
const RELATION_NAME_MAX_LENGTH = 120;
const RELATION_URL_MAX_LENGTH = 2048;
const RELATION_TYPE_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/**
 * The types a run may write. The templates show any other type under "Related", but a model's made-up type
 * would become a public claim nobody chose, so generated entries keep to the seven the templates name.
 */
export const GENERATED_RELATION_TYPES: ReadonlySet<string> = new Set([
    'alternative_to',
    'open_source_alternative_to',
    'competitor_of',
    'integrates_with',
    'built_on',
    'fork_of',
    'replaces',
]);

/**
 * The items a relation may point at: the slug of every item of the Work,
 * found by its slug, by its name as written and by its slugified name.
 */
export type RelationTargets = ReadonlyMap<string, string>;

export interface ItemRelationScope {
    /** Slug of the item that declares the relations: a relation to it is dropped. */
    readonly selfSlug: string;
    readonly targets: RelationTargets;
}

type RelationTargetSource = Partial<Pick<ItemData, 'name' | 'slug'>>;

/**
 * Index the Work's items for {@link ItemRelationScope.targets}. A slug always
 * wins over another item's name that slugifies to the same text.
 */
export function indexRelationTargets(items: readonly RelationTargetSource[]): RelationTargets {
    const targets = new Map<string, string>();
    for (const item of items) {
        const slug = slugOf(item);
        if (slug) {
            targets.set(slug, slug);
        }
    }
    for (const item of items) {
        const slug = slugOf(item);
        for (const nameKey of [writtenNameKey(item.name), slugOrEmpty(item.name)]) {
            const isNewNameKey = nameKey !== '' && !targets.has(nameKey);
            if (slug && isNewNameKey) {
                targets.set(nameKey, slug);
            }
        }
    }
    return targets;
}

/** The well-formed relations of a raw list, at most {@link MAX_ITEM_RELATIONS}. */
export function normalizeItemRelations(raw: unknown, scope: ItemRelationScope): ItemRelation[] {
    return collectRelations(raw, scope, new Set<string>(), MAX_ITEM_RELATIONS);
}

/**
 * The relations to write on a generated item: the ones its YAML already has,
 * as written, then the generated ones it does not have yet, normalized, up to
 * {@link MAX_ITEM_RELATIONS} in all. Answers `existing` itself when nothing is
 * added (absent stays absent), and when the YAML value is not a list.
 */
export function mergeItemRelations(
    existing: ItemData['relations'],
    generated: unknown,
    scope: ItemRelationScope,
): ItemData['relations'] {
    const kept = existing ?? [];
    if (!Array.isArray(kept)) {
        return existing;
    }
    const seen = new Set<string>();
    for (const entry of kept) {
        const relation = normalizeItemRelation(entry, scope);
        if (relation) {
            seen.add(relationKey(relation));
        }
    }
    const room = MAX_ITEM_RELATIONS - kept.length;
    const added = collectRelations(generated, scope, seen, room);
    if (added.length > 0) {
        return [...kept, ...added];
    }
    // An empty or null `relations` is no relations, so the item is written without the key.
    if (kept.length === 0) {
        return undefined;
    }
    return existing;
}

/** The item with its `relations`, or the item unchanged (no key) when it has none. */
export function withItemRelations(item: ItemData, relations: ItemData['relations']): ItemData {
    if (relations === undefined) {
        return item;
    }
    return { ...item, relations };
}

function collectRelations(
    raw: unknown,
    scope: ItemRelationScope,
    seen: Set<string>,
    max: number,
): ItemRelation[] {
    const relations: ItemRelation[] = [];
    if (!Array.isArray(raw)) {
        return relations;
    }
    for (const entry of raw) {
        if (relations.length >= max) {
            break;
        }
        const relation = normalizeItemRelation(entry, scope);
        if (!relation) {
            continue;
        }
        const key = relationKey(relation);
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        relations.push(relation);
    }
    return relations;
}

function normalizeItemRelation(entry: unknown, scope: ItemRelationScope): ItemRelation | null {
    if (!isRecord(entry)) {
        return null;
    }
    const type = normalizeRelationType(entry.type);
    if (!type) {
        return null;
    }
    const name = normalizeRelationName(entry.name);
    const item = resolveRelationTarget(entry.item, name, scope.targets);
    if (item === scope.selfSlug) {
        return null;
    }
    if (!item && !name) {
        return null;
    }
    return buildRelation(type, item, name, normalizeRelationUrl(entry.url));
}

/**
 * `Alternative To` / `alternative-to` / `alternativeTo` → `alternative_to`; null when it is not one of
 * {@link GENERATED_RELATION_TYPES}.
 */
function normalizeRelationType(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    if (value.length > RELATION_TYPE_MAX_LENGTH) {
        return null;
    }
    const words = value.trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2');
    const type = words.toLowerCase().replace(/[\s_-]+/g, '_');
    if (!RELATION_TYPE_PATTERN.test(type)) {
        return null;
    }
    if (!GENERATED_RELATION_TYPES.has(type)) {
        return null;
    }
    return type;
}

function normalizeRelationName(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const name = value.replace(/\s+/g, ' ').trim();
    if (name === '' || name.length > RELATION_NAME_MAX_LENGTH) {
        return undefined;
    }
    return name;
}

function normalizeRelationUrl(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const url = value.trim();
    if (url.length > RELATION_URL_MAX_LENGTH) {
        return undefined;
    }
    if (!isHttpUrl(url)) {
        return undefined;
    }
    return url;
}

function isHttpUrl(value: string): boolean {
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

/** The slug of the Work's item the relation points at, by `item` first, then by `name`. */
function resolveRelationTarget(
    item: unknown,
    name: string | undefined,
    targets: RelationTargets,
): string | undefined {
    const byItem = findTarget(item, targets);
    if (byItem) {
        return byItem;
    }
    return findTarget(name, targets);
}

/** "C" and "C#" slugify to the same text, so the slug and the name as written go first. */
function findTarget(value: unknown, targets: RelationTargets): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const keys = [value.trim(), writtenNameKey(value), slugOrEmpty(value)];
    const knownKey = keys.find((key) => targets.has(key));
    return targets.get(knownKey ?? '');
}

/** A `url` is the outside product's website, so it is kept only next to a `name`. */
function buildRelation(
    type: string,
    item: string | undefined,
    name: string | undefined,
    url: string | undefined,
): ItemRelation {
    const relation: { type: string; item?: string; name?: string; url?: string } = { type };
    if (item) {
        relation.item = item;
    }
    if (name) {
        relation.name = name;
    }
    if (name && url) {
        relation.url = url;
    }
    return relation;
}

/** Same `type` and same target: an item by slug, an outside product by name. */
function relationKey(relation: ItemRelation): string {
    return `${relation.type}|${relationTargetKey(relation)}`;
}

function relationTargetKey(relation: ItemRelation): string {
    if (relation.item) {
        return `item:${relation.item}`;
    }
    return `name:${(relation.name ?? '').toLowerCase()}`;
}

function slugOf(item: RelationTargetSource): string {
    const slug = slugOrEmpty(item.slug);
    if (slug) {
        return slug;
    }
    return slugOrEmpty(item.name);
}

/** A key for the name as written, which no slug can equal. */
function writtenNameKey(name: unknown): string {
    if (typeof name !== 'string' || !name.trim()) {
        return '';
    }
    return `name:${name.trim().toLowerCase()}`;
}

function slugOrEmpty(value: unknown): string {
    if (typeof value !== 'string') {
        return '';
    }
    return slugifyText(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
