import { hashSlug, losesLettersInSlug } from './text.utils';

export interface SlugHolder {
    readonly id: string;
    readonly name: string;
}

export interface FreeSlugOptions {
    readonly name: string;
    /** The slug the name gives. */
    readonly slug: string;
    readonly prefix: string;
    readonly findHolder: (slug: string) => Promise<SlugHolder | null>;
    /** The row that is renamed, which may keep a slug it has. */
    readonly ownId?: string;
}

/**
 * The slug a name can take, or `null` when the name is there already.
 *
 * "Отчёт 2026" and "План 2026" both give `-2026`, because a slug keeps only Latin letters and
 * digits. They are two names, so the second one gets `<prefix>-<hash of the name>`.
 */
export async function findFreeSlug(options: FreeSlugOptions): Promise<string | null> {
    const { name, slug, prefix, findHolder, ownId } = options;
    const holder = await findHolder(slug);
    if (!holder || holder.id === ownId) {
        return slug;
    }
    if (holder.name === name || !losesLettersInSlug(name)) {
        return null;
    }

    const ownSlug = hashSlug(name, prefix);
    const ownHolder = await findHolder(ownSlug);
    if (!ownHolder || ownHolder.id === ownId) {
        return ownSlug;
    }
    return null;
}
