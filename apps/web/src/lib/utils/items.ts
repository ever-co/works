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

/**
 * The categories an item can be put in: the ones the items have, as they store them, and the ones
 * of the Work that no item has yet, by the id the items would store.
 */
export function getCategoryChoices(
    items: readonly ItemData[],
    categories: readonly Category[],
): string[] {
    const used = [...new Set(items.flatMap((item) => getCategoryNames(item.category)))];
    const usedIds = new Set(used.map((name) => String(name).trim().toLowerCase()));
    const unused = categories
        .map((category) => category.id)
        .filter((id) => !usedIds.has(id.trim().toLowerCase()));
    return [...used, ...unused];
}
