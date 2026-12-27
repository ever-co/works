import { normalizeUrl } from '@ever-works/plugin/pipeline';
import { comparableText, plainName } from '../../utils/same-name';
import { slugifyOrHash, slugifyText } from '../../utils/text.utils';

export interface SluggedItem {
    readonly name?: string;
    readonly slug?: string;
    readonly source_url?: string;
    readonly description?: string;
}

export interface ItemSlugOptions {
    /** The items the Work has, or had until a recreate cleared them. */
    readonly existing: readonly SluggedItem[];
    /** The existing items are gone, so a slug that none of the new ones takes over is free. */
    readonly isRecreate?: boolean;
    /** The slugs of items a recreate leaves in place: these are not free. */
    readonly saved?: ReadonlySet<string>;
}

type ItemMatch = (existing: SluggedItem, item: SluggedItem) => boolean;

const isSameName: ItemMatch = (one, other) => {
    const name = comparableText(one.name);
    return name !== '' && name === comparableText(other.name);
};

const isSimilarName: ItemMatch = (one, other) => {
    const name = plainName(one.name);
    return name !== '' && name === plainName(other.name);
};

const isSameSource: ItemMatch = (one, other) => {
    const source = normalizeUrl(String(one.source_url ?? ''));
    return source !== '' && source === normalizeUrl(String(other.source_url ?? ''));
};

/** The item was sent with its slug, and only its name and source are new. */
const isRenamed: ItemMatch = (existing, item) => {
    const slugsOfName = [slugifyText(item.name ?? ''), baseSlugOf({ name: item.name })];
    const hasOwnSlug = !slugsOfName.includes(slugOfItem(item));
    const description = comparableText(item.description);
    const isSameDescription = description === comparableText(existing.description);
    return hasOwnSlug && description !== '' && isSameDescription;
};

const isSameNameAndSource: ItemMatch = (one, other) =>
    isSameName(one, other) && isSameSource(one, other);

/** From the surest sign that two items are one to the weakest. */
const MATCHES: readonly ItemMatch[] = [
    isSameNameAndSource,
    isSameName,
    isSameSource,
    isRenamed,
    isSimilarName,
];

export function slugOfItem(item: SluggedItem): string {
    return slugifyText(item.slug || item.name || '');
}

function hasLatinLetterOrDigit(slug: string): boolean {
    return /[a-z0-9]/.test(slug);
}

function baseSlugOf(item: SluggedItem): string {
    const slug = slugOfItem(item);
    if (hasLatinLetterOrDigit(slug)) {
        return slug;
    }
    return slugifyOrHash(item.name ?? '', 'item');
}

/** `-` or nothing for a name without a Latin letter or digit: such items were stored under it once. */
function formerSlugsOf(item: SluggedItem): string[] {
    const slug = slugifyText(item.name ?? '');
    if (hasLatinLetterOrDigit(slug)) {
        return [];
    }
    return [slug];
}

/** The existing items by slug, and by the slug that a number was added to (`c-2` under `c`). */
class ExistingItems {
    private readonly bySlug = new Map<string, SluggedItem>();
    private readonly variants = new Map<string, string[]>();

    constructor(items: readonly SluggedItem[]) {
        for (const item of items) {
            const slug = slugOfItem(item);
            this.bySlug.set(slug, item);
            const base = slug.replace(/-\d+$/, '');
            if (base !== slug) {
                this.variants.set(base, [...(this.variants.get(base) ?? []), slug]);
            }
        }
    }

    has(slug: string): boolean {
        return this.bySlug.has(slug);
    }

    get(slug: string): SluggedItem | undefined {
        return this.bySlug.get(slug);
    }

    /** The slugs an item may have been stored under before. */
    placesOf(item: SluggedItem): string[] {
        const base = baseSlugOf(item);
        const copies = (this.variants.get(base) ?? []).filter((slug) =>
            this.isCopyFor(item, base, slug),
        );
        const places = [base, slugOfItem(item), ...formerSlugsOf(item), ...copies];
        return places.filter((slug) => slug !== '' && this.bySlug.has(slug));
    }

    /**
     * `c-2` of "C#" got its number because `c` was taken. The number of `windows-11` belongs to the
     * name "Windows 11", so that slug is no place for an item called "Windows".
     */
    private isCopyFor(item: SluggedItem, base: string, slug: string): boolean {
        const existing = this.bySlug.get(slug) ?? {};
        const slugOfName = baseSlugOf({ name: existing.name });
        return slugOfName === base || isSimilarName(existing, item);
    }
}

/**
 * The slug of each item of a generation run, in the same order.
 *
 * Different names can lead to one slug: "C", "C++" and "C#" all give `c`, and a name without a
 * Latin letter gives none. Such an item gets a slug of its own (`c-2`, `item-<hash>`), so it never
 * takes the place of another one. An item the Work has already is known again by its name, its
 * source, or by its slug and description, and keeps its slug. Two items of one run with the same
 * name are one item, also when the run found two addresses for it.
 */
export function assignItemSlugs(
    items: readonly SluggedItem[],
    { existing, isRecreate = false, saved = new Set<string>() }: ItemSlugOptions,
): string[] {
    const existingItems = new ExistingItems(existing);
    const slugs = new Map<number, string>();
    const takenBy = new Map<string, SluggedItem>();

    const isOpenTo = (slug: string, item: SluggedItem): boolean => {
        const holder = takenBy.get(slug);
        return !holder || isSameName(holder, item) || isSimilarName(holder, item);
    };
    const place = (index: number, slug: string): void => {
        slugs.set(index, slug);
        if (!takenBy.has(slug)) {
            takenBy.set(slug, items[index]);
        }
    };

    for (const isMatch of MATCHES) {
        items.forEach((item, index) => {
            if (slugs.has(index)) {
                return;
            }
            const known = existingItems.placesOf(item).find((slug) => {
                const existingItem = existingItems.get(slug);
                return isMatch(existingItem, item) && isOpenTo(slug, item);
            });
            if (known !== undefined) {
                place(index, known);
            }
        });
    }

    items.forEach((item, index) => {
        if (slugs.has(index)) {
            return;
        }
        const base = baseSlugOf(item);
        const isFree = (slug: string): boolean => {
            if (takenBy.has(slug)) {
                return isOpenTo(slug, item);
            }
            const isReplaced = isRecreate && !saved.has(slug);
            return isReplaced || !existingItems.has(slug);
        };
        let slug = base;
        for (let number = 2; !isFree(slug); number += 1) {
            slug = `${base}-${number}`;
        }
        place(index, slug);
    });

    return items.map((_item, index) => slugs.get(index) as string);
}
