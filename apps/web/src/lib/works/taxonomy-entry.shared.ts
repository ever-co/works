import { encodeAddressPart } from '@/lib/utils/address-part';

interface TaxonomyEntry {
    id: string;
    name: string;
}

/**
 * Tells two categories, tags or collections apart. The id alone does not: names without Latin
 * letters can share one.
 */
export function taxonomyEntryKey(entry: TaxonomyEntry): string {
    return JSON.stringify([entry.id, entry.name]);
}

/**
 * The end of the address of one entry. `-` stands for an empty id, which no address can carry, and
 * the current name tells the API which of several entries with one id is meant.
 */
export function taxonomyEntryPath(id: string, currentName?: string): string {
    const segment = encodeAddressPart(id || '-');
    if (!currentName) {
        return segment;
    }
    return `${segment}?${new URLSearchParams({ currentName })}`;
}
