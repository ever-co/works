import type { ItemData, Tag } from '@ever-works/contracts';
import { slugifyOrHash } from '../utils/text.utils';

/** An item file edited by hand can hold both forms in one list. */
type StoredTag = string | Tag;

function isTagEntry(tag: StoredTag): tag is Tag {
    return typeof tag === 'object' && tag !== null;
}

/**
 * The tags of an item after somebody edited them. An item that stores its tags with an id keeps
 * that form, and every tag that stays keeps its id.
 */
export function tagsAfterEdit(
    existing: readonly StoredTag[] | undefined,
    sent: string[],
): ItemData['tags'] {
    const names = [...new Set(sent.map((name) => name.trim()))].filter((name) => name !== '');
    const storedTags: readonly StoredTag[] = Array.isArray(existing) ? existing : [];
    const entries = storedTags.filter(isTagEntry);
    if (entries.length === 0) {
        return names;
    }
    return names.map((name) => {
        const entry = entries.find((tag) => tag.name === name);
        return entry ?? { id: slugifyOrHash(name, 'tag'), name };
    });
}
