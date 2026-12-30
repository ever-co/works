import { Category, ItemData } from '@/lib/api/types-only';

export function getCategoryName(category: ItemData['category']): string {
    if (!category) {
        return '';
    }

    // Handle string array - return first category
    if (Array.isArray(category)) {
        return category[0] || '';
    }

    return category as string;
}

export function getCategoryNames(category: ItemData['category']): string[] {
    if (!category) {
        return [];
    }

    // Handle string array
    if (Array.isArray(category)) {
        return [...category];
    }

    return [category as string];
}

/** A file edited by hand can hold a number, or nothing, where the name or id of a category belongs. */
function categoryText(value: unknown): string {
    return String(value ?? '').trim();
}

/**
 * The categories an item can be put in: the ones the items have, as they store them, and the ones
 * of the Work that no item has yet, by the id the items would store.
 */
export function getCategoryChoices(
    items: readonly ItemData[],
    categories: readonly Category[],
): string[] {
    const stored = items.flatMap((item) => getCategoryNames(item.category)).map(categoryText);
    const used = new Set(stored.filter((name) => name !== ''));
    const usedIds = new Set([...used].map((name) => name.toLowerCase()));
    const ids = categories.map((category) => categoryText(category.id));
    const unused = ids.filter((id) => id !== '' && !usedIds.has(id.toLowerCase()));
    return [...new Set([...used, ...unused])];
}
