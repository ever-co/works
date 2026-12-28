import type { Collection } from '@ever-works/contracts';

function comparable(value: unknown): string {
    return String(value ?? '')
        .trim()
        .toLowerCase();
}

/**
 * The id under which an item stores the collection it is put in, or an empty text when it is to be
 * in none. An id the Work does not have is refused: the item would be in a group nobody can see.
 */
export function collectionToStore(asked: string, collections: readonly Collection[]): string {
    const id = comparable(asked);
    if (id === '') {
        return '';
    }
    const collection = collections.find((entry) => comparable(entry.id) === id);
    if (!collection) {
        throw new Error(
            `This Work has no collection "${asked.trim()}". Create it first, or choose another one.`,
        );
    }
    return collection.id;
}
