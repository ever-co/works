import type { ItemData } from '@ever-works/contracts';
import { slugifyOrHash, slugifyText } from '../utils/text.utils';
import type {
    ImportDuplicateMatch,
    ImportDuplicateStrategy,
    ImportRowData,
} from './item-import-export.types';

export type ImportExistingItem = Pick<ItemData, 'slug' | 'source_url'> & { name?: string };

export interface ImportRowIdentity {
    /** The place of the row: the item it duplicates, or a slug nobody uses yet. */
    slug: string;
    duplicate?: ImportDuplicateMatch;
    /** The item was already written by an earlier row of this file, which must not be lost. */
    isRepeat?: boolean;
}

interface Holder {
    name?: string;
    sourceUrl?: string;
    isFromFile: boolean;
}

type FileRow = Pick<ImportRowData, 'name' | 'slug' | 'source_url'>;

function comparableName(name: string | undefined): string {
    return String(name ?? '')
        .trim()
        .toLowerCase();
}

function slugVariant(slug: string, variant: number): string {
    if (variant === 1) {
        return slug;
    }
    return `${slug}-${variant}`;
}

function nameWithUrl(name: string | undefined, sourceUrl: string | undefined): string {
    return JSON.stringify([comparableName(name), sourceUrl]);
}

/**
 * Decides for each row of an import file which item it is. The preview and the import itself both
 * ask here, so a row is a duplicate in both or in none.
 *
 * A row is an item that exists when it has its slug, its source URL or, without a slug of its own,
 * its name. Two different names can still lead to one slug ("C", "C++" and "C#", or two Russian
 * names), and then the later row gets the next free number instead of the place of the other item.
 *
 * With the `update` strategy a duplicate is written over the item, so there each item takes one
 * row of the file at most: a further row with the same name is a repeat, one with another name is
 * an item of its own.
 */
export class ImportIdentities {
    private readonly holders = new Map<string, Holder>();
    private readonly slugsByUrl = new Map<string, string[]>();
    private readonly slugsInFile: ReadonlySet<string>;
    private readonly namesInFile: ReadonlySet<string>;
    private readonly namesWithUrlInFile: ReadonlySet<string>;

    constructor(
        existingItems: ReadonlyArray<ImportExistingItem>,
        rows: ReadonlyArray<FileRow>,
        private readonly strategy: ImportDuplicateStrategy = 'skip',
    ) {
        for (const item of existingItems) {
            if (item.slug) {
                this.addHolder(item.slug, item.name, item.source_url, false);
            }
        }
        this.slugsInFile = new Set(rows.map((row) => slugifyText(row.slug ?? '')));
        this.namesInFile = new Set(rows.map((row) => comparableName(row.name)));
        this.namesWithUrlInFile = new Set(rows.map((row) => nameWithUrl(row.name, row.source_url)));
    }

    /** Which item the row is. A row that is written counts for the rows after it, so ask once. */
    identify(row: ImportRowData): ImportRowIdentity {
        const identity = this.decide(row);
        const isSkipped = identity.duplicate !== undefined && this.strategy === 'skip';
        if (!isSkipped && !identity.isRepeat) {
            this.addHolder(identity.slug, row.name, row.source_url, true);
        }
        return identity;
    }

    private decide(row: ImportRowData): ImportRowIdentity {
        const ownSlug = row.slug ? slugifyText(row.slug) : '';
        const wantedSlug = ownSlug || slugifyOrHash(row.name, 'item');

        for (const slug of this.itemsLike(row, ownSlug, wantedSlug)) {
            const duplicate = this.matchOf(row, slug);
            if (!this.isWritten(slug)) {
                return { slug, duplicate };
            }
            if (this.hasNameOf(slug, row)) {
                return { slug, duplicate, isRepeat: true };
            }
        }
        return { slug: this.freeSlug(wantedSlug, ownSlug) };
    }

    /** The items the row can be, the surest one first. */
    private itemsLike(row: ImportRowData, ownSlug: string, wantedSlug: string): string[] {
        const found: string[] = [];
        if (this.holders.has(ownSlug)) {
            found.push(ownSlug);
        }

        const withUrl = this.slugsByUrl.get(row.source_url) ?? [];
        const withUrlAndName = withUrl.filter((slug) => this.hasNameOf(slug, row));
        found.push(...withUrlAndName.filter((slug) => !this.isWritten(slug)));
        found.push(...withUrlAndName.filter((slug) => this.isWritten(slug)));

        const withName = ownSlug ? undefined : this.slugKnownByName(row, wantedSlug);
        if (withName) {
            found.push(withName);
        }

        const withUrlOnly = withUrl.filter((slug) => this.canBeRenamed(slug));
        if (withUrlOnly.includes(wantedSlug)) {
            found.push(wantedSlug);
        }
        found.push(...[...withUrlOnly].reverse());
        return found;
    }

    private isWritten(slug: string): boolean {
        return this.strategy === 'update' && this.holders.get(slug)?.isFromFile === true;
    }

    private hasNameOf(slug: string, row: ImportRowData): boolean {
        return comparableName(this.holders.get(slug)?.name) === comparableName(row.name);
    }

    /** An update gives the item the row's name, so it leaves an item whose name is in the file. */
    private canBeRenamed(slug: string): boolean {
        if (this.strategy !== 'update') {
            return true;
        }
        return !this.namesInFile.has(comparableName(this.holders.get(slug)?.name));
    }

    private slugKnownByName(row: ImportRowData, wantedSlug: string): string | undefined {
        for (let variant = 1; ; variant += 1) {
            const candidate = slugVariant(wantedSlug, variant);
            const holder = this.holders.get(candidate);
            if (holder && this.isKnownByName(holder, row)) {
                return candidate;
            }
            if (!holder && !this.slugsInFile.has(candidate)) {
                return undefined;
            }
        }
    }

    /**
     * An item of the Work with the name of the row is the same item with a new source URL, unless
     * the file has another row with that name and the item's own URL. Two rows of one file with one
     * name and two URLs are two items.
     */
    private isKnownByName(holder: Holder, row: ImportRowData): boolean {
        if (holder.isFromFile) {
            return false;
        }
        if (this.namesWithUrlInFile.has(nameWithUrl(row.name, holder.sourceUrl))) {
            return false;
        }
        if (holder.name === undefined) {
            return true;
        }
        return comparableName(holder.name) === comparableName(row.name);
    }

    /** The first slug nobody uses. One that a row of the file asks for is left to that row. */
    private freeSlug(wantedSlug: string, ownSlug: string): string {
        for (let variant = 1; ; variant += 1) {
            const candidate = slugVariant(wantedSlug, variant);
            const isAskedFor = candidate !== ownSlug && this.slugsInFile.has(candidate);
            if (!this.holders.has(candidate) && !isAskedFor) {
                return candidate;
            }
        }
    }

    private matchOf(row: ImportRowData, slug: string): ImportDuplicateMatch {
        const match: ImportDuplicateMatch = { slug };
        if (this.slugsByUrl.get(row.source_url)?.includes(slug)) {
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
        const formerUrl = this.holders.get(slug)?.sourceUrl;
        if (formerUrl) {
            const others = this.slugsByUrl.get(formerUrl)?.filter((other) => other !== slug);
            this.slugsByUrl.set(formerUrl, others ?? []);
        }
        this.holders.set(slug, { name, sourceUrl, isFromFile });
        if (sourceUrl) {
            const slugs = this.slugsByUrl.get(sourceUrl) ?? [];
            this.slugsByUrl.set(sourceUrl, [...slugs, slug]);
        }
    }
}
