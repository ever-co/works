import type {
    ConflictResolution,
    ImportPreview,
    ImportRepositoryToCreate,
} from '@/lib/api/account-transfer.types';

/** How many private repositories the import will create under one Git account. */
export interface RepositoriesForAccount {
    account: string;
    count: number;
}

/** What the summary step says about the person's Git account before the import is applied. */
export interface ImportRepositoryForecast {
    repositories: RepositoriesForAccount[];
    /** How many Works the import makes or updates whose content stays out for lack of an account. */
    worksWithoutGitAccount: number;
}

type Resolutions = ReadonlyMap<string, ConflictResolution>;

function strategyOf(slug: string, resolutions: Resolutions): ConflictResolution['strategy'] {
    return resolutions.get(slug)?.strategy ?? 'skip';
}

function isCreated(entry: ImportRepositoryToCreate, resolutions: Resolutions): boolean {
    if (!entry.onStrategy) {
        return true;
    }
    return strategyOf(entry.slug, resolutions) === entry.onStrategy;
}

function accountOf(repository: string): string {
    const slash = repository.indexOf('/');
    if (slash < 0) {
        return repository;
    }
    return repository.slice(0, slash);
}

function countByAccount(entries: ImportRepositoryToCreate[]): RepositoriesForAccount[] {
    const counts = new Map<string, number>();
    for (const entry of entries) {
        const account = accountOf(entry.repository);
        counts.set(account, (counts.get(account) ?? 0) + 1);
    }
    return Array.from(counts, ([account, count]) => ({ account, count }));
}

function isImported(slug: string, conflictSlugs: Set<string>, resolutions: Resolutions): boolean {
    if (!conflictSlugs.has(slug)) {
        return true;
    }
    return strategyOf(slug, resolutions) !== 'skip';
}

/**
 * The private repositories the import will create, per Git account, as the answers to the
 * short names in use stand now: a repository the API tied to "Overwrite" or to "Import with new
 * slug" counts only while that answer is chosen, and "Skip" counts none. A Work the import skips
 * is left out of the Works without a Git account too.
 */
export function importRepositoryForecast(
    preview: ImportPreview,
    resolutions: Resolutions,
): ImportRepositoryForecast {
    const toCreate = preview.repositoriesToCreate ?? [];
    const created = toCreate.filter((entry) => isCreated(entry, resolutions));
    const conflictSlugs = new Set(preview.conflicts.map((conflict) => conflict.slug));
    const withoutAccount = preview.worksWithoutGitAccount ?? [];
    const imported = withoutAccount.filter((slug) => isImported(slug, conflictSlugs, resolutions));
    return { repositories: countByAccount(created), worksWithoutGitAccount: imported.length };
}
