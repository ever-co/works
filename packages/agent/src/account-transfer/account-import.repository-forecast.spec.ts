import type { Logger } from '@nestjs/common';
import { NoGitCredentialsError } from '../facades/git.facade';
import { AccountImportService } from './account-import.service';
import type { AccountExportPayload, ExportedWork, ImportPreview } from './types';

// The shared test stub of p-map runs every call at once; this one keeps its limit, which a test
// below checks.
jest.mock('p-map', () => ({
    __esModule: true,
    default: async <T, R>(
        input: Iterable<T>,
        mapper: (value: T, index: number) => Promise<R>,
        options?: { concurrency?: number },
    ): Promise<R[]> => {
        const items = Array.from(input);
        const results: R[] = new Array(items.length);
        let next = 0;
        const runUntilDone = async (): Promise<void> => {
            while (next < items.length) {
                const index = next;
                next += 1;
                results[index] = await mapper(items[index], index);
            }
        };
        const limit = options?.concurrency ?? items.length;
        const runners = Array.from({ length: Math.min(limit, items.length) }, runUntilDone);
        await Promise.all(runners);
        return results;
    },
}));

function work(slug: string, owner: string, withContent = true): ExportedWork {
    const dir = { name: slug, slug, owner, gitProvider: 'github' } as ExportedWork;
    if (withContent) {
        dir.items = [{ name: 'Soup', slug: 'soup' }] as ExportedWork['items'];
    }
    return dir;
}

/**
 * Before Nadia presses "Apply Import", the check of her file says which private repositories
 * the import will create in her Git account, with the same existence check the import makes.
 */
describe('AccountImportService preview, the repositories the import creates', () => {
    let existingWorks: Array<Record<string, unknown>>;
    let importedFromOwner: string | null;
    let gitFacade: { getUser: jest.Mock; repositoryExists: jest.Mock };
    let workRepository: Record<string, jest.Mock>;

    beforeEach(() => {
        existingWorks = [];
        importedFromOwner = null;
        gitFacade = {
            getUser: jest.fn().mockResolvedValue({ id: '1', login: 'nadia' }),
            repositoryExists: jest.fn().mockResolvedValue(false),
        };
        workRepository = {
            findByUser: jest.fn(async () => existingWorks),
            findByOwnerAndSlug: jest.fn(
                async ({ owner, slug }: { owner: string; slug: string }) =>
                    existingWorks.find((row) => row.owner === owner && row.slug === slug) ?? null,
            ),
            findMovedByImport: jest.fn().mockResolvedValue([]),
            findAllByUserAndSlug: jest.fn(async (_userId: string, slug: string) =>
                existingWorks.filter((row) => row.slug === slug),
            ),
            findImportedFromOwner: jest.fn(async () => importedFromOwner),
        };
    });

    async function preview(works: ExportedWork[]): Promise<ImportPreview> {
        const unused = {} as never;
        const service = new AccountImportService(
            unused,
            workRepository as never,
            unused,
            unused,
            unused,
            unused,
            unused,
            { findById: jest.fn().mockResolvedValue({ id: 'user-2', username: 'nadia' }) } as never,
            unused,
            unused,
            gitFacade as never,
            unused,
        );
        const { logger } = service as unknown as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const payload = {
            version: 1,
            includesSecrets: false,
            data: {
                profile: { username: 'nadia-old', email: 'nadia@example.com' },
                works,
                userPlugins: [],
            },
        } as unknown as AccountExportPayload;
        return service.previewImport('user-2', payload);
    }

    it('names the repository under the connected login, not the owner in the file', async () => {
        const result = await preview([work('recipes', 'nadia-old')]);

        expect(gitFacade.repositoryExists).toHaveBeenCalledWith('nadia-old', 'recipes-data', {
            userId: 'user-2',
            providerId: 'github',
        });
        expect(result.repositoriesToCreate).toEqual([
            { slug: 'recipes', repository: 'nadia/recipes-data' },
        ]);
        expect(result.worksWithoutGitAccount).toBeUndefined();
    });

    it('counts neither a Work whose repository exists nor a Work without content', async () => {
        gitFacade.repositoryExists.mockImplementation(
            async (_owner: string, repo: string) => repo === 'recipes-data',
        );

        const result = await preview([
            work('recipes', 'nadia-old'),
            work('notes', 'nadia-old', false),
        ]);

        expect(gitFacade.repositoryExists).toHaveBeenCalledTimes(1);
        expect(result.repositoriesToCreate).toBeUndefined();
    });

    it('counts no repository whose name the connected login already holds', async () => {
        gitFacade.repositoryExists.mockImplementation(
            async (owner: string, repo: string) => owner === 'nadia' && repo === 'recipes-data',
        );

        const result = await preview([work('recipes', 'nadia-old')]);

        expect(gitFacade.repositoryExists).toHaveBeenCalledWith('nadia', 'recipes-data', {
            userId: 'user-2',
            providerId: 'github',
        });
        expect(result.repositoriesToCreate).toBeUndefined();
    });

    it('counts a short name in use only for "Import with new slug" when its Work is in use', async () => {
        existingWorks = [{ id: 'work-1', slug: 'recipes', owner: 'nadia-old', name: 'Recipes' }];

        const result = await preview([work('recipes', 'nadia-old')]);

        expect(result.repositoriesToCreate).toEqual([
            { slug: 'recipes', repository: 'nadia/recipes-imported-data', onStrategy: 'rename' },
        ]);
    });

    it('counts nothing for "Import with new slug" when the import would refuse that slug', async () => {
        existingWorks = [{ id: 'work-1', slug: 'My.Recipes', owner: 'nadia-old', name: 'Recipes' }];

        const result = await preview([work('My.Recipes', 'nadia-old')]);

        expect(result.repositoriesToCreate).toBeUndefined();
    });

    it('also counts "Overwrite" for a Work whose imported content never arrived', async () => {
        existingWorks = [{ id: 'work-1', slug: 'recipes', owner: 'nadia-old', name: 'Recipes' }];
        importedFromOwner = 'nadia-old';

        const result = await preview([work('recipes', 'nadia-old')]);

        expect(result.repositoriesToCreate).toEqual([
            { slug: 'recipes', repository: 'nadia/recipes-data', onStrategy: 'overwrite' },
            { slug: 'recipes', repository: 'nadia/recipes-imported-data', onStrategy: 'rename' },
        ]);
    });

    it('counts one repository for two Works of one short name in the file', async () => {
        const result = await preview([
            work('recipes', 'nadia-old'),
            work('recipes', 'garden-club'),
        ]);

        expect(result.repositoriesToCreate).toEqual([
            { slug: 'recipes', repository: 'nadia/recipes-data' },
        ]);
    });

    it('leaves out a Work whose short name cannot name a repository, as the import does', async () => {
        const result = await preview([work('my recipes', 'nadia-old'), work('notes', 'nadia-old')]);

        expect(result.repositoriesToCreate).toEqual([
            { slug: 'notes', repository: 'nadia/notes-data' },
        ]);
    });

    it('says which content stays out when no Git account is connected', async () => {
        gitFacade.getUser.mockRejectedValue(new NoGitCredentialsError('github', 'user-2'));

        const result = await preview([
            work('recipes', 'nadia-old'),
            work('notes', 'nadia-old', false),
        ]);

        expect(result.worksWithoutGitAccount).toEqual(['recipes']);
        expect(result.repositoriesToCreate).toBeUndefined();
        expect(gitFacade.repositoryExists).not.toHaveBeenCalled();
    });

    it('still opens when a check fails, and leaves that Work out of the count', async () => {
        gitFacade.repositoryExists.mockRejectedValue(new Error('HTTP Error: 502 Bad Gateway'));

        const result = await preview([work('recipes', 'nadia-old')]);

        expect(result.valid).toBe(true);
        expect(result.repositoriesToCreate).toBeUndefined();
    });

    it('asks about several repositories at once for a large file', async () => {
        let inFlight = 0;
        let mostAtOnce = 0;
        gitFacade.repositoryExists.mockImplementation(async () => {
            inFlight += 1;
            mostAtOnce = Math.max(mostAtOnce, inFlight);
            await new Promise((resolve) => setTimeout(resolve, 5));
            inFlight -= 1;
            return false;
        });
        const works = Array.from({ length: 20 }, (_unused, index) =>
            work(`work-${index}`, 'nadia-old'),
        );

        const result = await preview(works);

        expect(result.repositoriesToCreate).toHaveLength(20);
        expect(mostAtOnce).toBeGreaterThan(1);
        expect(mostAtOnce).toBeLessThanOrEqual(6);
        expect(gitFacade.getUser).toHaveBeenCalledTimes(1);
    });
});
