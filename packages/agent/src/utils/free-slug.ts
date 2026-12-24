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

/**
 * The slug a name can take, or `null` when the name is there already.
 *
 * A slug keeps only Latin letters and digits, so different names can give the same one: "Отчёт 2026"
 * and "План 2026" both give `-2026`, "AIアシスタント" and "AI" both give `ai`. The second one gets
 * `<prefix>-<hash of the name>`.
 */
export async function findFreeSlug(options: FreeSlugOptions): Promise<string | null> {
    const { name, slug, prefix, findEntries, findHolder, ownId } = options;
    const isTakenByAnother = (entry: NamedEntry | null): entry is NamedEntry =>
        entry !== null && entry.id !== ownId;

    const entries = await findEntries();
    const others = entries.filter(isTakenByAnother);
    if (others.some((entry) => isSameEntryName(entry.name, name))) {
        return null;
    }

    const holder = await findHolder(slug);
    if (!isTakenByAnother(holder)) {
        return slug;
    }
    if (isSameEntryName(holder.name, name)) {
        return null;
    }

    const ownSlug = hashSlug(name, prefix);
    const ownHolder = await findHolder(ownSlug);
    return isTakenByAnother(ownHolder) ? null : ownSlug;
}
