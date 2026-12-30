import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@nestjs/common';
import { NoGitCredentialsError } from '../facades/git.facade';
import { AccountImportService } from './account-import.service';
import type { ConflictResolution, ExportedWork, ImportResult } from './types';

/** The private step of the import that imports one Work of the file. */
interface WorkImport {
    importWork(
        userId: string,
        user: unknown,
        dir: ExportedWork,
        resolutionMap: Map<string, ConflictResolution>,
        includesSecrets: boolean,
        result: ImportResult,
    ): Promise<void>;
}

type Row = Record<string, unknown> & { id: string; userId: string; owner: string; slug: string };

const NOT_FOUND = Object.assign(new Error('HTTP Error: 404 Not Found'), {
    code: 'HttpError',
    data: { statusCode: 404 },
});

/** The person's Works, kept between imports the way the database keeps them. */
class WorkRows {
    readonly rows: Row[] = [];
    private next = 1;

    /**
     * A read never carries `importedFromOwner`, which no default read selects, and answers the
     * owner of its repositories as the entity does.
     */
    private read(row: Row): Row {
        const { importedFromOwner: _hidden, ...visible } = row;
        return { ...visible, getRepoOwner: () => visible.owner } as Row;
    }

    findByOwnerAndSlug = jest.fn(async (where: { userId: string; owner: string; slug: string }) => {
        const row = this.rows.find(
            (candidate) =>
                candidate.userId === where.userId &&
                candidate.owner === where.owner &&
                candidate.slug === where.slug,
        );
        return row ? this.read(row) : null;
    });

    findMovedByImport = jest.fn(
        async (where: { userId: string; importedFromOwner: string; slug: string }) =>
            this.rows
                .filter(
                    (row) =>
                        row.userId === where.userId &&
                        row.slug === where.slug &&
                        row.importedFromOwner === where.importedFromOwner &&
                        row.owner !== where.importedFromOwner,
                )
                .map((row) => this.read(row)),
    );

    findAllByUserAndSlug = jest.fn(async (userId: string, slug: string) =>
        this.rows
            .filter((row) => row.userId === userId && row.slug === slug)
            .map((row) => this.read(row)),
    );

    findImportedFromOwner = jest.fn(async (id: string) => {
        const row = this.rows.find((candidate) => candidate.id === id);
        return (row?.importedFromOwner as string | null | undefined) ?? null;
    });

    countByUserAndSlug = jest.fn(
        async (userId: string, slug: string) =>
            this.rows.filter((row) => row.userId === userId && row.slug === slug).length,
    );

    existsByUserAndSlug = jest.fn(async (userId: string, slug: string) =>
        this.rows.some((row) => row.userId === userId && row.slug === slug),
    );

    create = jest.fn(async (dto: Partial<Row>) => {
        const row = { ...dto, id: `work-${this.next++}` } as Row;
        this.rows.push(row);
        return this.read(row);
    });

    update = jest.fn(async (id: string, patch: Partial<Row>) => {
        const row = this.rows.find((candidate) => candidate.id === id);
        Object.assign(row ?? {}, patch);
    });

    seed(row: Omit<Row, 'id'>): void {
        this.rows.push({ ...row, id: `work-${this.next++}` } as Row);
    }
}

/**
 * Nadia moves her Works from her old account (`nadia-old` on GitHub) to a new one, whose Git
 * login is `nadia`. The first import creates the data repository under `nadia` and moves the
 * Work there; importing the same file again must land in that Work.
 */
describe('AccountImportService, importing a file a second time', () => {
    let root: string;
    let works: WorkRows;
    let repositories: Map<string, string>;
    let gitFacade: Record<string, jest.Mock>;

    const user = { id: 'user-2', username: 'nadia', email: 'nadia@example.com' };
    const recipes = {
        name: 'Recipes',
        slug: 'recipes',
        owner: 'nadia-old',
        gitProvider: 'github',
        items: [{ name: 'Soup', slug: 'soup', description: 'Warm', markdown: '# Soup' }],
    } as unknown as ExportedWork;

    beforeEach(async () => {
        root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'account-import-earlier-'));
        works = new WorkRows();
        repositories = new Map();
        gitFacade = {
            cloneOrPull: jest.fn(async ({ owner, repo }: { owner: string; repo: string }) => {
                const clone = repositories.get(`${owner}/${repo}`);
                if (!clone) throw NOT_FOUND;
                return clone;
            }),
            repositoryExists: jest.fn(async (owner: string, repo: string) =>
                repositories.has(`${owner}/${repo}`),
            ),
            createRepository: jest.fn(async ({ name }: { name: string }) => {
                const fullName = `nadia/${name}`;
                if (repositories.has(fullName)) {
                    return { owner: 'nadia', name, fullName };
                }
                const clone = path.join(root, `clone-${repositories.size + 1}`);
                await fs.promises.mkdir(clone);
                repositories.set(fullName, clone);
                return { id: `70${repositories.size}`, owner: 'nadia', name, fullName };
            }),
            addAll: jest.fn().mockResolvedValue(undefined),
            getStatus: jest
                .fn()
                .mockResolvedValue([{ path: 'data/soup/soup.yml', status: 'added' }]),
            commit: jest.fn().mockResolvedValue('sha-1'),
            push: jest.fn().mockResolvedValue(undefined),
            getCurrentBranch: jest.fn().mockResolvedValue('main'),
            resolveRef: jest.fn().mockResolvedValue('tip-of-main'),
            resetBranchTo: jest.fn().mockResolvedValue(undefined),
        };
    });

    afterEach(async () => {
        await fs.promises.rm(root, { recursive: true, force: true });
    });

    async function importOnce(
        dir: ExportedWork,
        resolutions: ConflictResolution[] = [],
    ): Promise<ImportResult> {
        const unused = {} as never;
        const importer = new AccountImportService(
            unused,
            works as never,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            unused,
            gitFacade as never,
            unused,
        ) as unknown as WorkImport;
        const { logger } = importer as unknown as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        const resolutionMap = new Map(
            resolutions.map((resolution) => [resolution.slug, resolution]),
        );
        const result = {
            worksCreated: 0,
            worksUpdated: 0,
            worksSkipped: 0,
            warnings: [],
            errors: [],
        } as unknown as ImportResult;
        await importer.importWork('user-2', user, dir, resolutionMap, false, result);
        return result;
    }

    const overwrite: ConflictResolution = { slug: 'recipes', strategy: 'overwrite' };

    it('lands in the Work the first import moved, after a complete import', async () => {
        await importOnce(recipes);

        const again = await importOnce(recipes, [overwrite]);

        expect(works.rows).toHaveLength(1);
        expect(works.rows[0]).toEqual(
            expect.objectContaining({ owner: 'nadia', importedFromOwner: 'nadia-old' }),
        );
        expect(again.worksUpdated).toBe(1);
        expect(again.worksCreated).toBe(0);
        expect(again.warnings).toEqual([]);
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
    });

    it('lands in the Work the first import moved, after its push failed', async () => {
        gitFacade.push.mockRejectedValueOnce(new Error('connection lost'));
        const first = await importOnce(recipes);
        expect(first.worksWithoutContent).toEqual(['recipes']);

        const again = await importOnce(recipes, [overwrite]);

        expect(works.rows).toHaveLength(1);
        expect(again.worksUpdated).toBe(1);
        expect(again.warnings).toEqual([]);
        expect(again.worksWithoutContent).toBeUndefined();
        expect(gitFacade.cloneOrPull).toHaveBeenLastCalledWith(
            expect.objectContaining({ owner: 'nadia', repo: 'recipes-data' }),
            expect.anything(),
        );
        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
    });

    it('overwrites none of two Works an earlier import made from the same entry', async () => {
        for (const owner of ['nadia', 'nadia-work']) {
            works.seed({
                userId: 'user-2',
                owner,
                slug: 'recipes',
                importedFromOwner: 'nadia-old',
            });
        }

        const result = await importOnce(recipes, [overwrite]);

        expect(works.update).not.toHaveBeenCalled();
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        expect(result.worksSkipped).toBe(1);
        expect(result.warnings).toEqual([
            '"recipes" was not overwritten: an earlier import made more than one of your Works from it (nadia/recipes, nadia-work/recipes). Choose "Import with new slug" to import it as another Work.',
        ]);
    });

    it('still imports such an entry under a new short name', async () => {
        for (const owner of ['nadia', 'nadia-work']) {
            works.seed({
                userId: 'user-2',
                owner,
                slug: 'recipes',
                importedFromOwner: 'nadia-old',
            });
        }

        const result = await importOnce(recipes, [{ slug: 'recipes', strategy: 'rename' }]);

        expect(result.worksCreated).toBe(1);
        expect(works.rows.map((row) => row.slug)).toContain('recipes-imported');
    });

    it("never takes a Work another person's import made from the same owner", async () => {
        works.seed({
            userId: 'user-9',
            owner: 'nadia',
            slug: 'recipes',
            importedFromOwner: 'nadia-old',
        });

        await importOnce(recipes);

        expect(works.findMovedByImport).toHaveBeenCalledWith({
            userId: 'user-2',
            importedFromOwner: 'nadia-old',
            slug: 'recipes',
        });
        expect(works.rows.filter((row) => row.userId === 'user-2')).toHaveLength(1);
    });

    it('creates the repository once for two Works of one short name in one file', async () => {
        const club = { ...recipes, owner: 'garden-club' } as ExportedWork;

        await importOnce(recipes);
        const second = await importOnce(club);

        expect(gitFacade.createRepository).toHaveBeenCalledTimes(1);
        expect(second.worksWithoutContent).toEqual(['recipes']);
        expect(second.warnings).toEqual([
            expect.stringContaining('choose "Import with new slug" for it'),
        ]);
    });

    describe('a Work whose content stayed out of the first import', () => {
        async function importAfter(firstImport: () => Promise<void>, cause: () => void) {
            await firstImport();
            const first = await importOnce(recipes);
            expect(first.worksWithoutContent).toEqual(['recipes']);
            cause();
            return importOnce(recipes, [overwrite]);
        }

        function expectContentArrived(again: ImportResult): void {
            expect(works.rows).toHaveLength(1);
            expect(works.rows[0]).toEqual(
                expect.objectContaining({ owner: 'nadia', importedFromOwner: 'nadia-old' }),
            );
            expect(again.worksWithoutContent).toBeUndefined();
            expect(again.createdRepositories).toEqual(['nadia/recipes-data']);
            expect(gitFacade.push).toHaveBeenCalledTimes(1);
        }

        it('gets its content once a Git account is connected', async () => {
            const again = await importAfter(
                async () => {
                    gitFacade.cloneOrPull.mockRejectedValueOnce(
                        new NoGitCredentialsError('github', 'user-2'),
                    );
                },
                () => undefined,
            );

            expectContentArrived(again);
        });

        it('gets its content once its repository can be created', async () => {
            const again = await importAfter(
                async () => {
                    gitFacade.createRepository.mockRejectedValueOnce(
                        new Error('Resource not accessible'),
                    );
                },
                () => undefined,
            );

            expectContentArrived(again);
        });

        it('gets its content once a repository of that name is renamed', async () => {
            const taken = path.join(root, 'taken');
            const again = await importAfter(
                async () => {
                    await fs.promises.mkdir(taken);
                    repositories.set('nadia/recipes-data', taken);
                },
                () => {
                    repositories.delete('nadia/recipes-data');
                },
            );

            expectContentArrived(again);
        });
    });

    it('takes a Work whose content arrived under the owner in the file for one in use', async () => {
        const own = path.join(root, 'own');
        await fs.promises.mkdir(own);
        repositories.set('nadia-old/recipes-data', own);
        await importOnce(recipes);
        expect(works.rows[0].importedFromOwner).toBeNull();

        repositories.delete('nadia-old/recipes-data');
        const again = await importOnce(recipes, [overwrite]);

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(works.rows[0].owner).toBe('nadia-old');
        expect(again.warnings).toEqual([
            'Repo data for work "recipes" could not be imported: HTTP Error: 404 Not Found',
        ]);
    });

    it.each([
        ['a Work in use', {}],
        [
            'a Work an import made that was generated since',
            { importedFromOwner: 'nadia-old', generateStatus: { status: 'done' } },
        ],
        [
            'a Work an import made that records a data repository',
            { importedFromOwner: 'nadia-old', dataRepositoryFullName: 'nadia-old/recipes-data' },
        ],
    ])('creates nothing for %s', async (_case, fields) => {
        works.seed({ userId: 'user-2', owner: 'nadia-old', slug: 'recipes', ...fields });

        const result = await importOnce(recipes, [overwrite]);

        expect(gitFacade.createRepository).not.toHaveBeenCalled();
        expect(works.rows[0].owner).toBe('nadia-old');
        expect(result.worksWithoutContent).toEqual(['recipes']);
    });
});
