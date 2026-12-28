import { workSlugWithSuffix } from '@ever-works/contracts';
import type {
    AccountExportPayload,
    ConflictResolution,
    ImportPreview,
} from '@/lib/api/account-transfer.types';
import { isWorkSlugTooLong, slugifyForWork } from '@/lib/works/work-slug.shared';

/** What the server said about a slug. `unknown`: no answer, so the import itself will tell. */
export type SlugAnswer =
    { kind: 'free' } | { kind: 'taken'; suggestion?: string } | { kind: 'unknown' };

/** `slug` is the name as it will be saved, which can differ from what was typed. */
export type RenameStatus =
    | { kind: 'empty' }
    | { kind: 'tooLong' }
    | { kind: 'repeated'; slug: string }
    | { kind: 'checking'; slug: string }
    | { kind: 'free'; slug: string }
    | { kind: 'taken'; slug: string; suggestion?: string }
    | { kind: 'unknown'; slug: string };

/** The new name the import gives when nobody chooses one. */
export function proposedRename(slug: string): string {
    return workSlugWithSuffix(slug, 'imported');
}

/** The slugs the import creates as they stand in the file: a renamed Work cannot have one of them. */
export function slugsCreatedAsIs(
    preview: ImportPreview,
    payload: AccountExportPayload | null,
): ReadonlySet<string> {
    const inUse = new Set(preview.conflicts.map((conflict) => conflict.slug));
    const works: { slug?: unknown }[] = payload?.data?.works ?? [];
    const created = preview.repositoriesToCreate ?? [];
    const slugs = [...works, ...created].map((work) => work?.slug);
    return new Set(
        slugs.filter((slug): slug is string => typeof slug === 'string' && !inUse.has(slug)),
    );
}

function countOf(slug: string, slugs: readonly string[]): number {
    return slugs.filter((other) => other === slug).length;
}

/** The state of every new name, by the slug the Work has in the file. */
export function renameStatuses(
    names: ReadonlyMap<string, string>,
    createdAsIs: ReadonlySet<string>,
    answers: ReadonlyMap<string, SlugAnswer>,
): ReadonlyMap<string, RenameStatus> {
    const chosen = [...names.values()].map(slugifyForWork);

    const statusOf = (typed: string): RenameStatus => {
        const slug = slugifyForWork(typed);
        if (!slug) return { kind: 'empty' };
        if (isWorkSlugTooLong(slug)) return { kind: 'tooLong' };
        const isRepeated = createdAsIs.has(slug) || countOf(slug, chosen) > 1;
        if (isRepeated) return { kind: 'repeated', slug };
        const answer = answers.get(slug);
        if (!answer) return { kind: 'checking', slug };
        return { ...answer, slug };
    };

    return new Map([...names].map(([original, typed]) => [original, statusOf(typed)]));
}

/** The import waits: this name is being checked, or would leave the Work out. */
export function blocksImport(status: RenameStatus): boolean {
    return status.kind !== 'free' && status.kind !== 'unknown';
}

/** The answers to send, each renamed Work with the name that was chosen for it. */
export function resolutionsToSend(
    resolutions: Iterable<ConflictResolution>,
    names: ReadonlyMap<string, string>,
): ConflictResolution[] {
    return [...resolutions].map((resolution) => {
        if (resolution.strategy !== 'rename') return resolution;
        const newSlug = slugifyForWork(names.get(resolution.slug) ?? '');
        if (!newSlug) return resolution;
        return { ...resolution, newSlug };
    });
}
