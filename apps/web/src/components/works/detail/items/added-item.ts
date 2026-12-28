import type { ItemData } from '@/lib/api/types-only';

/** The items with a new one first. An item that was sent again takes the place it has. */
export function withAddedItem(items: ItemData[], added: ItemData): ItemData[] {
    const isThere = items.some((item) => item.slug === added.slug);
    if (added.slug && isThere) {
        return items.map((item) => (item.slug === added.slug ? added : item));
    }
    return [added, ...items];
}
