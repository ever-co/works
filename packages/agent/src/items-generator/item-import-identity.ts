import type { ItemData } from '@ever-works/contracts';
import { slugifyOrHash, slugifyText } from '../utils/text.utils';
import type { ImportDuplicateMatch, ImportRowData } from './item-import-export.types';

export type ImportExistingItem = Pick<ItemData, 'slug' | 'source_url'> & { name?: string };

export interface ImportRowIdentity {
    /** The place of the row: the item it duplicates, or a slug nobody uses yet. */
    slug: string;
    duplicate?: ImportDuplicateMatch;
}

interface Holder {
    name?: string;
    sourceUrl?: string;
    isFromFile: boolean;
}

function comparableName(name: string | undefined): string {
    return String(name ?? '')
        .trim()
        .toLowerCase();
}

/**
 * Decides for each row of an import file which item it is. The preview and the import itself both
 * ask here, so a row is a duplicate in both or in none.
 *
 * A row is an item that exists when it has its slug, its source URL or, without a slug of its own,
 * its name. Two different names can still lead to one slug ("C", "C++" and "C#", or two Russian
 * names), and then the later row gets the next free number instead of the place of the other item.
 */
export class ImportIdentities {
    private readonly holders = new Map<string, Holder>();
    private readonly slugsByUrl = new Map<string, string[]>();
    private readonly urlsInFile: ReadonlySet<string>;
    private readonly slugsInFile: ReadonlySet<string>;

    constructor(
        existingItems: ReadonlyArray<ImportExistingItem>,
        rows: ReadonlyArray<Pick<ImportRowData, 'slug' | 'source_url'>>,
    ) {
        for (const item of existingItems) {
            if (item.slug) {
                this.addHolder(item.slug, item.name, item.source_url, false);
            }
        }
        this.urlsInFile = new Set(rows.flatMap((row) => row.source_url || []));
        this.slugsInFile = new Set(rows.flatMap((row) => row.slug || []));
    }

    /** Which item the row is. Its place is taken for the rows after it, so call it once per row. */
    identify(row: ImportRowData): ImportRowIdentity {
        const identity = this.decide(row);
        this.addHolder(identity.slug, row.name, row.source_url, true);
        return identity;
    }

    private decide(row: ImportRowData): ImportRowIdentity {
        const ownSlug = row.slug ? slugifyText(row.slug) : '';
        if (ownSlug && this.holders.has(ownSlug)) {
            return { slug: ownSlug, duplicate: this.matchOf(row, ownSlug) };
        }

        const wantedSlug = ownSlug || slugifyOrHash(row.name, 'item');
        const slugOfUrl = this.slugWithUrlOf(row, wantedSlug);
        if (slugOfUrl) {
            return { slug: slugOfUrl, duplicate: this.matchOf(row, wantedSlug) };
        }
        if (ownSlug) {
            return { slug: ownSlug };
        }
        return this.identifyByName(row, wantedSlug);
    }

    private identifyByName(row: ImportRowData, wantedSlug: string): ImportRowIdentity {
        let candidate = wantedSlug;
        for (let variant = 2; ; variant += 1) {
            const holder = this.holders.get(candidate);
            const isFree = !holder && !this.slugsInFile.has(candidate);
            if (isFree) {
                return { slug: candidate };
            }
            if (holder && this.isKnownByName(holder, row)) {
                return { slug: candidate, duplicate: { slug: candidate } };
            }
            candidate = `${wantedSlug}-${variant}`;
        }
    }

    /**
     * An item of the Work with the name of the row is the same item with a new source URL, unless
     * the file has a row for that item's own URL. Two rows of one file with one name and two URLs
     * are two items.
     */
    private isKnownByName(holder: Holder, row: ImportRowData): boolean {
        if (holder.isFromFile) {
            return false;
        }
        if (holder.sourceUrl && this.urlsInFile.has(holder.sourceUrl)) {
            return false;
        }
        if (holder.name === undefined) {
            return true;
        }
        return comparableName(holder.name) === comparableName(row.name);
    }

    /** Several items can share a source URL. The one with the name or the slug of the row wins. */
    private slugWithUrlOf(row: ImportRowData, wantedSlug: string): string | undefined {
        const slugs = this.slugsByUrl.get(row.source_url) ?? [];
        const withSameName = slugs.find(
            (slug) => comparableName(this.holders.get(slug)?.name) === comparableName(row.name),
        );
        if (withSameName) {
            return withSameName;
        }
        if (slugs.includes(wantedSlug)) {
            return wantedSlug;
        }
        return slugs[slugs.length - 1];
    }

    private matchOf(row: ImportRowData, slug: string): ImportDuplicateMatch {
        const match: ImportDuplicateMatch = {};
        if (this.holders.has(slug)) {
            match.slug = slug;
        }
        if (this.slugsByUrl.has(row.source_url)) {
            match.source_url = row.source_url;
        }
        return match;
    }

    private addHolder(
        slug: string,
        name: string | undefined,
        sourceUrl: string | undefined,
        isFromFile: boolean,
    ): void {
        this.holders.set(slug, { name, sourceUrl, isFromFile });
        if (!sourceUrl) {
            return;
        }
        const slugs = this.slugsByUrl.get(sourceUrl) ?? [];
        if (!slugs.includes(slug)) {
            this.slugsByUrl.set(sourceUrl, [...slugs, slug]);
        }
    }
}
