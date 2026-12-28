import { z } from 'zod';
import { tool } from 'ai';
import { loadItemsForList, updateItem } from '@/app/actions/dashboard/items';
import type { UserConfirmationCheck } from './generated/confirmation';
import { CONFIRMED_FIELD_DESCRIPTION, requireUserConfirmation } from './confirm-gate';

const MAX_LISTED_NAMES = 10;

interface Entry {
    /** The slug of an item, the id of a collection. */
    key: string;
    name: string;
}

/** A file edited by hand can hold a number, or nothing, where a name or an id belongs. */
function comparable(value: unknown): string {
    return String(value ?? '')
        .trim()
        .toLowerCase();
}

/** The entry with this key, or every entry with this name. */
function entriesMeantBy(text: string, entries: Entry[]): Entry[] {
    const asked = comparable(text);
    const withKey = entries.filter((entry) => comparable(entry.key) === asked);
    if (withKey.length > 0) {
        return withKey;
    }
    return entries.filter((entry) => comparable(entry.name) === asked);
}

function listed(texts: string[]): string {
    const shown = texts.slice(0, MAX_LISTED_NAMES).join(', ');
    if (texts.length > MAX_LISTED_NAMES) {
        return `${shown}, …`;
    }
    return shown;
}

interface Lookup {
    found?: Entry;
    problem?: string;
}

function findItem(text: string, items: Entry[]): Lookup {
    const meant = entriesMeantBy(text, items);
    if (meant.length === 1) {
        return { found: meant[0] };
    }
    if (meant.length > 1) {
        const slugs = listed(meant.map((item) => item.key));
        return { problem: `${meant.length} items have the name "${text}": ${slugs}. Which one?` };
    }
    const similar = items.filter((item) => comparable(item.name).includes(comparable(text)));
    if (similar.length === 0) {
        return { problem: `This Work has no item "${text}".` };
    }
    const names = listed(similar.map((item) => item.name));
    return { problem: `This Work has no item "${text}". Similar names: ${names}.` };
}

function findCollection(text: string, collections: Entry[]): Lookup {
    const meant = entriesMeantBy(text, collections);
    if (meant.length === 1) {
        return { found: meant[0] };
    }
    if (meant.length > 1) {
        const ids = listed(meant.map((collection) => collection.key));
        return {
            problem: `${meant.length} collections have the name "${text}": ${ids}. Which one?`,
        };
    }
    if (collections.length === 0) {
        return { problem: `This Work has no collection "${text}", and no other one either.` };
    }
    const names = listed(collections.map((collection) => collection.name));
    return { problem: `This Work has no collection "${text}". It has: ${names}.` };
}

/** The name of an entry, with its key when another entry has the same name. */
function labelOf(entry: Entry, entries: Entry[]): string {
    const namesakes = entries.filter(({ name }) => comparable(name) === comparable(entry.name));
    if (namesakes.length > 1) {
        return `${entry.name} (${entry.key})`;
    }
    return entry.name;
}

/** What the card shows: the item, the collection it leaves if there is one, and the new one. */
function moveText(item: string, from: string, to: string): string {
    if (from === '') {
        return `${item} → ${to}`;
    }
    return `${item}: ${from} → ${to}`;
}

function labelOfCollection(id: string, collections: Entry[]): string {
    const collection = collections.find((entry) => comparable(entry.key) === comparable(id));
    if (!collection) {
        return id;
    }
    return labelOf(collection, collections);
}

/**
 * Build `putItemInCollection`. One item for each call, like every tool of the chat. The names are
 * looked up before the user is asked, so the card shows the item that will be changed.
 */
export function createPutItemInCollectionTool(userConfirmed?: UserConfirmationCheck) {
    return tool({
        description: [
            'Put ONE item of a Work into one of its collections. An item is in one collection at most, so it leaves the one it was in.',
            'When the collection does not exist, offer to create it and never create it unasked.',
            'When several items have the name, ask the user which one.',
            'Requires user confirmation (call once without `confirmed`, then again with `confirmed: true` after the user agrees).',
        ].join(' '),
        inputSchema: z.object({
            workId: z.string().describe('Work ID'),
            item: z.string().min(1).describe('Slug or exact name of the item'),
            collection: z.string().min(1).describe('ID or exact name of the collection'),
            confirmed: z.boolean().optional().describe(CONFIRMED_FIELD_DESCRIPTION),
        }),
        execute: async ({ workId, item, collection, confirmed }) => {
            const list = await loadItemsForList(workId);
            if (list.itemsFailed || list.taxonomyFailed) {
                return {
                    success: false,
                    error: 'The items of this Work could not be read. Nothing was changed.',
                };
            }

            const items = list.items
                .filter(({ slug }) => Boolean(slug))
                .map(({ slug, name }) => ({ key: String(slug), name }));
            const collections = list.collections.map(({ id, name }) => ({ key: id, name }));
            const itemLookup = findItem(item, items);
            const chosenItem = itemLookup.found;
            if (!chosenItem) {
                return { success: false, error: itemLookup.problem };
            }
            const collectionLookup = findCollection(collection, collections);
            const chosenCollection = collectionLookup.found;
            if (!chosenCollection) {
                return { success: false, error: collectionLookup.problem };
            }

            const itemLabel = labelOf(chosenItem, items);
            const collectionLabel = labelOf(chosenCollection, collections);
            const stored = list.items.find(({ slug }) => String(slug) === chosenItem.key);
            const current = String(stored?.collection ?? '');
            if (comparable(current) === comparable(chosenCollection.key)) {
                return {
                    success: true,
                    message: `"${itemLabel}" is in the collection "${collectionLabel}" already.`,
                };
            }

            const card = requireUserConfirmation({
                toolName: 'putItemInCollection',
                action: 'Put an item into a collection',
                target: itemLabel,
                args: { workId, item, collection },
                confirmed,
                userConfirmed,
                kind: 'change',
                preview: moveText(
                    itemLabel,
                    labelOfCollection(current, collections),
                    collectionLabel,
                ),
            });
            if (card) return card;

            const result = await updateItem(workId, {
                item_slug: chosenItem.key,
                collection: chosenCollection.key,
            });
            if (result.status !== 'success') {
                return { success: false, error: result.message };
            }
            return {
                success: true,
                message: result.message,
                item: itemLabel,
                collection: collectionLabel,
            };
        },
    });
}
