import { describe, expect, it } from 'vitest';
import type { ConflictResolution, ImportPreview } from '@/lib/api/account-transfer.types';
import { importRepositoryForecast } from './import-repository-forecast';

function preview(overrides: Partial<ImportPreview>): ImportPreview {
    return {
        valid: true,
        errors: [],
        version: 2,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'nadia-old', email: 'nadia@example.com' },
        workCount: 2,
        totalItemCount: 4,
        userPluginCount: 0,
        conflicts: [],
        missingPlugins: [],
        ...overrides,
    };
}

function answers(...entries: ConflictResolution[]): Map<string, ConflictResolution> {
    return new Map(entries.map((entry) => [entry.slug, entry]));
}

const recipesConflict = { slug: 'recipes', existingName: 'Recipes', incomingName: 'Recipes' };

describe('importRepositoryForecast', () => {
    it('counts the repositories of Works the import makes, per Git account', () => {
        const result = importRepositoryForecast(
            preview({
                repositoriesToCreate: [
                    { slug: 'recipes', repository: 'nadia/recipes-data' },
                    { slug: 'garden', repository: 'nadia/garden-data' },
                    { slug: 'club', repository: 'garden-club/club-data' },
                ],
            }),
            answers(),
        );

        expect(result.repositories).toEqual([
            { account: 'nadia', count: 2 },
            { account: 'garden-club', count: 1 },
        ]);
    });

    it('follows the answer chosen for a short name in use', () => {
        const toCreate = preview({
            conflicts: [recipesConflict],
            repositoriesToCreate: [
                { slug: 'recipes', repository: 'nadia/recipes-data', onStrategy: 'overwrite' },
                {
                    slug: 'recipes',
                    repository: 'nadia/recipes-imported-data',
                    onStrategy: 'rename',
                },
            ],
        });

        const skipped = importRepositoryForecast(toCreate, answers());
        const overwritten = importRepositoryForecast(
            toCreate,
            answers({ slug: 'recipes', strategy: 'overwrite' }),
        );
        const renamed = importRepositoryForecast(
            toCreate,
            answers({ slug: 'recipes', strategy: 'rename' }),
        );

        expect(skipped.repositories).toEqual([]);
        expect(overwritten.repositories).toEqual([{ account: 'nadia', count: 1 }]);
        expect(renamed.repositories).toEqual([{ account: 'nadia', count: 1 }]);
    });

    it('counts the Works without a Git account the import does not skip', () => {
        const withoutAccount = preview({
            conflicts: [recipesConflict],
            worksWithoutGitAccount: ['recipes', 'garden'],
        });

        expect(importRepositoryForecast(withoutAccount, answers()).worksWithoutGitAccount).toBe(1);
        expect(
            importRepositoryForecast(
                withoutAccount,
                answers({ slug: 'recipes', strategy: 'overwrite' }),
            ).worksWithoutGitAccount,
        ).toBe(2);
    });

    it('says nothing for a preview from an API that does not forecast', () => {
        expect(importRepositoryForecast(preview({}), answers())).toEqual({
            repositories: [],
            worksWithoutGitAccount: 0,
        });
    });
});
