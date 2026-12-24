import { isSameName } from './same-name';
import { hashSlug, slugifyText } from './text.utils';

export interface NamedEntry {
    readonly id: string;
    readonly name: string;
}

export interface FreeSlugOptions {
    readonly name: string;
    /** The slug the name gives. */
    readonly slug: string;
    readonly prefix: string;
    /** The entries that are in the same place, whatever their slug. */
    readonly findEntries: () => Promise<readonly NamedEntry[]>;
    readonly findHolder: (slug: string) => Promise<NamedEntry | null>;
    /** The entry that is renamed. It may keep its name and its slug. */
    readonly ownId?: string;
}

/**
 * Whether two names name one entry, whatever their capitals, spaces and signs. "Data Bot" and
 * "DataBot" have always been two, because their slugs differ.
 */
export function isSameEntryName(one: string, other: string): boolean {
    return slugifyText(one) === slugifyText(other) && isSameName(one, other);
}

/** The slug a name can take, or the entry that has this name already. */
export type NamePlace =
    | { readonly slug: string; readonly takenBy: null }
    | { readonly slug: null; readonly takenBy: NamedEntry };

/**
 * Where a name goes among the entries of one place.
 *
 * A slug keeps only Latin letters and digits, so different names can give the same one: "Отчёт 2026"
 * and "План 2026" both give `-2026`, "AIアシスタント" and "AI" both give `ai`. The second one gets
 * `<prefix>-<hash of the name>`.
 */
export async function findNamePlace(options: FreeSlugOptions): Promise<NamePlace> {
    const { name, slug, prefix, findEntries, findHolder, ownId } = options;
    const isTakenByAnother = (entry: NamedEntry | null): entry is NamedEntry =>
        entry !== null && entry.id !== ownId;

    const entries = await findEntries();
    const namesake = entries
        .filter(isTakenByAnother)
        .find((entry) => isSameEntryName(entry.name, name));
    if (namesake) {
        return { slug: null, takenBy: namesake };
    }

    const holder = await findHolder(slug);
    if (!isTakenByAnother(holder)) {
        return { slug, takenBy: null };
    }
    if (isSameEntryName(holder.name, name)) {
        return { slug: null, takenBy: holder };
    }

    const ownSlug = hashSlug(name, prefix);
    const ownHolder = await findHolder(ownSlug);
    if (isTakenByAnother(ownHolder)) {
        return { slug: null, takenBy: ownHolder };
    }
    return { slug: ownSlug, takenBy: null };
}

/** The slug a name can take, or `null` when the name is there already. */
export async function findFreeSlug(options: FreeSlugOptions): Promise<string | null> {
    const place = await findNamePlace(options);
    return place.slug;
}
