import { ConflictException, NotFoundException } from '@nestjs/common';

interface TaxonomyEntry {
    id: string;
    name: string;
}

export type TaxonomyEntryKind = 'category' | 'tag' | 'collection';

const LABELS: Record<TaxonomyEntryKind, { one: string; many: string }> = {
    category: { one: 'Category', many: 'categories' },
    tag: { one: 'Tag', many: 'tags' },
    collection: { one: 'Collection', many: 'collections' },
};

function idOf(entry: TaxonomyEntry): string {
    return String(entry.id ?? '');
}

function nameOf(entry: TaxonomyEntry): string {
    return String(entry.name ?? '').trim();
}

/** An id without a letter or digit (`""`, `"-"`) is all that is left of a name like "メモ". */
function isUsableId(id: string): boolean {
    return /[\p{L}\p{N}]/u.test(id);
}

/**
 * The position of the one entry a caller means by its id.
 *
 * Several entries can share an id, because names without Latin letters all became `""` or `"-"`.
 * `currentName` tells those apart. It also reaches an entry with the id `""`, which no address can
 * carry: any id without a letter or digit stands for it then. An id of its own is enough without
 * the name, so a name that is out of date does no harm.
 */
export function findTaxonomyEntry(
    entries: readonly TaxonomyEntry[],
    id: string,
    currentName: unknown,
    kind: TaxonomyEntryKind,
): number {
    const { one, many } = LABELS[kind];
    const name = typeof currentName === 'string' ? currentName.trim() : '';
    const withoutUsableId = name !== '' && !isUsableId(id);

    const sharing = entries.filter((entry) => {
        if (withoutUsableId) {
            return !isUsableId(idOf(entry));
        }
        return idOf(entry) === id;
    });
    const nameDecides = withoutUsableId || (name !== '' && sharing.length > 1);
    const meant = nameDecides ? sharing.filter((entry) => nameOf(entry) === name) : sharing;

    if (meant.length === 0) {
        throw new NotFoundException(`${one} not found`);
    }
    if (new Set(meant.map(nameOf)).size > 1) {
        throw new ConflictException(
            `Several ${many} have the id "${id}". Send the name of the one you mean as currentName.`,
        );
    }
    const entry = meant.find((candidate) => idOf(candidate) === id) ?? meant[0];
    return entries.indexOf(entry);
}

/** Whether another entry has the name that the entry at `position` is about to get. */
export function isNameTaken(
    entries: readonly TaxonomyEntry[],
    position: number,
    newName: string,
): boolean {
    const wanted = newName.trim().toLowerCase();
    if (nameOf(entries[position]).toLowerCase() === wanted) {
        return false;
    }
    return entries.some((entry) => nameOf(entry).toLowerCase() === wanted);
}
