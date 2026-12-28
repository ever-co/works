import type { ItemData } from '@/lib/api/types-only';

/** Finding links reads the page of an item, so the address has to be one of a web page. */
function hasPage(item: ItemData): boolean {
    return /^https?:\/\//i.test(item.source_url ?? '');
}

/** The items the server takes a picture for in `missing` mode. */
export function countItemsWithoutPicture(items: readonly ItemData[]): number {
    const withoutPicture = items.filter((item) => Boolean(item.source_url) && !item.images?.length);
    return withoutPicture.length;
}

export type ItemsToLink = { withoutLinks: number; all: number };

/** The items the server reads for links in `missing` and in `all` mode. */
export function countItemsToLink(items: readonly ItemData[]): ItemsToLink {
    const readable = items.filter(hasPage);
    const withoutLinks = readable.filter((item) => !item.relations?.length);
    return { withoutLinks: withoutLinks.length, all: readable.length };
}
