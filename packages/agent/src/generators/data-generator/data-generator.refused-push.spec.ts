import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import * as yaml from 'yaml';
import type { ReferenceEntry } from '@ever-works/plugin';
import { DataGeneratorService } from './data-generator.service';
import { DataRepository, type IDataConfig } from './data-repository';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../../utils/shared-checkout.utils';

/** The push refusal of isomorphic-git when somebody pushed after the pull. */
const REFUSED =
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.';

const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

function referenceTo(url: string): ReferenceEntry {
    return {
        url,
        normalized_url: url,
        last_attempted_at: '2026-12-24T10:00:00.000Z',
        status: 'success',
    };
}

type ListWriter = 'saveCategories' | 'saveTags' | 'saveCollections';

const WRITERS: Array<{ writer: ListWriter; file: string }> = [
    { writer: 'saveCategories', file: 'categories.yml' },
    { writer: 'saveTags', file: 'tags.yml' },
    { writer: 'saveCollections', file: 'collections.yml' },
];

describe('DataGeneratorService, a data save whose push is refused', () => {
    const work = {
        id: 'work-1',
        slug: 'field-notes',
        name: 'Field Notes',
        kind: 'directory',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        getDataRepo: () => 'field-notes-data',
        getRepoOwner: () => 'acme',
        resolveCommitter: () => AUTHOR,
    };
    const user = { id: 'user-1' };

    let dir: string;

    /** A git facade whose HEAD moves with the commits, the take backs and the pulls. */
    function makeGitFacade(overrides: Record<string, jest.Mock> = {}) {
        let head = 'sha-0';
        return {
            cloneOrPull: jest.fn().mockResolvedValue(dir),
            repositoryExists: jest.fn().mockResolvedValue(true),
            getStatus: jest.fn().mockResolvedValue([{ path: 'markdown/header.md' }]),
            addAll: jest.fn().mockResolvedValue(undefined),
            commit: jest.fn(async () => {
                head = 'sha-new';
                return head;
            }),
            push: jest.fn().mockResolvedValue(undefined),
            pull: jest.fn(async () => {
                head = 'sha-pulled';
            }),
            resolveRef: jest.fn(async () => head),
            getCurrentBranch: jest.fn().mockResolvedValue('main'),
            resetBranchTo: jest.fn(
                async (_provider: string, _dir: string, _branch: string, sha: string) => {
                    head = sha;
                },
            ),
            isInHistoryOf: jest.fn().mockResolvedValue(null),
            ...overrides,
        };
    }

    function makeService(gitFacade: ReturnType<typeof makeGitFacade>) {
        return new DataGeneratorService(
            gitFacade as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
    }

    function readList(file: string): unknown {
        return yaml.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
    }

    async function writeReferences(references: ReferenceEntry[]): Promise<void> {
        const repository = await DataRepository.create(dir);
        await repository.writeReferences(references);
    }

    async function readReferences(): Promise<ReferenceEntry[]> {
        const repository = await DataRepository.create(dir);
        return repository.getReferences();
    }

    async function keepReferences(
        gitFacade: ReturnType<typeof makeGitFacade>,
        references: ReferenceEntry[],
    ): Promise<void> {
        await makeService(gitFacade)['persistReferencesToExistingDataRepository'](
            work as never,
            user as never,
            references,
        );
    }

    async function writeWorksConfig(config: IDataConfig): Promise<void> {
        const repository = await DataRepository.create(dir);
        await repository.writeConfig(config);
    }

    beforeEach(async () => {
        dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-data-refused-push-'));
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await fs.promises.rm(dir, { recursive: true, force: true });
    });

    it.each(WRITERS)('$writer pulls and pushes once more', async ({ writer, file }) => {
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
        });
        const list = [{ id: 'maps', name: 'Maps' }];

        await makeService(gitFacade)[writer](work as never, user as never, list as never);

        expect(gitFacade.resetBranchTo).toHaveBeenCalledWith('github', dir, 'main', 'sha-0', [
            file,
        ]);
        expect(gitFacade.pull).toHaveBeenCalledTimes(1);
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(readList(file)).toEqual(list);
    });

    it.each(WRITERS)('$writer stages its own file only', async ({ writer, file }) => {
        const gitFacade = makeGitFacade();

        await makeService(gitFacade)[writer](work as never, user as never, [] as never);

        expect(gitFacade.addAll).toHaveBeenCalledWith('github', dir, { paths: [file] });
    });

    it.each(WRITERS)(
        '$writer takes the commit back without trying again when the push fails for another reason',
        async ({ writer }) => {
            const gitFacade = makeGitFacade({
                push: jest.fn().mockRejectedValue(new Error('HTTP Error: 403 Forbidden')),
            });

            await expect(
                makeService(gitFacade)[writer](work as never, user as never, [] as never),
            ).rejects.toThrow('403');

            expect(gitFacade.resetBranchTo).toHaveBeenCalledTimes(1);
            expect(gitFacade.pull).not.toHaveBeenCalled();
        },
    );

    describe('a change of one entry of a list', () => {
        type Apply = (service: DataGeneratorService, change: unknown) => Promise<unknown>;
        const CHANGES: Array<{ changer: string; file: string; apply: Apply }> = [
            {
                changer: 'changeCategories',
                file: 'categories.yml',
                apply: (service, change) =>
                    service.changeCategories(work as never, user as never, change as never),
            },
            {
                changer: 'changeTags',
                file: 'tags.yml',
                apply: (service, change) =>
                    service.changeTags(work as never, user as never, change as never),
            },
            {
                changer: 'changeCollections',
                file: 'collections.yml',
                apply: (service, change) =>
                    service.changeCollections(work as never, user as never, change as never),
            },
        ];

        function writeList(file: string, entries: unknown[]): Promise<void> {
            return fs.promises.writeFile(path.join(dir, file), yaml.stringify(entries), 'utf-8');
        }

        it.each(CHANGES)(
            '$changer applies it to the list somebody else pushed meanwhile',
            async ({ file, apply }) => {
                await writeList(file, [{ id: 'maps', name: 'Maps' }]);
                const gitFacade = makeGitFacade({
                    push: jest
                        .fn()
                        .mockRejectedValueOnce(new Error(REFUSED))
                        .mockResolvedValue(undefined),
                    pull: jest.fn(() =>
                        writeList(file, [
                            { id: 'maps', name: 'Maps' },
                            { id: 'coasts', name: 'Coasts' },
                        ]),
                    ),
                });
                const rename = (entries: Array<{ id: string; name: string }>) => {
                    const renamed = entries.map((entry) => {
                        if (entry.id !== 'maps') {
                            return entry;
                        }
                        return { ...entry, name: 'World maps' };
                    });
                    return { entries: renamed, result: renamed.length };
                };

                const result = await apply(makeService(gitFacade), rename);

                expect(gitFacade.push).toHaveBeenCalledTimes(2);
                expect(result).toBe(2);
                expect(readList(file)).toEqual([
                    { id: 'maps', name: 'World maps' },
                    { id: 'coasts', name: 'Coasts' },
                ]);
            },
        );

        it('answers the refusal of the change without committing anything', async () => {
            const gitFacade = makeGitFacade();
            const refuse = () => {
                throw new Error('No category with this id');
            };

            await expect(
                makeService(gitFacade).changeCategories(work as never, user as never, refuse),
            ).rejects.toThrow('No category with this id');

            expect(gitFacade.commit).not.toHaveBeenCalled();
            expect(gitFacade.push).not.toHaveBeenCalled();
        });

        it.each(CHANGES)(
            '$changer leaves the list file alone when the change is refused',
            async ({ file, apply }) => {
                const writtenBySync = [{ id: 'maps', name: 'Maps' }];
                await writeList(file, writtenBySync);
                const gitFacade = makeGitFacade();
                const refuse = () => {
                    throw new Error('An entry with this name already exists');
                };

                await expect(apply(makeService(gitFacade), refuse)).rejects.toThrow(
                    'already exists',
                );

                expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
                expect(readList(file)).toEqual(writtenBySync);
            },
        );
    });

    describe('a Work without a repository', () => {
        const projectWork = { ...work, kind: 'project' };

        it.each(WRITERS)('$writer refuses it before cloning anything', async ({ writer }) => {
            const gitFacade = makeGitFacade();

            await expect(
                makeService(gitFacade)[writer](projectWork as never, user as never, [] as never),
            ).rejects.toThrow('has no repository');

            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        });

        it('answers the README template of one whose derived repository is missing as before', async () => {
            const gitFacade = makeGitFacade({
                repositoryExists: jest.fn().mockResolvedValue(false),
            });

            const answer = await makeService(gitFacade).updateMarkdownTemplate(
                projectWork as never,
                user as never,
            );

            expect(answer).toMatchObject({ updated: false, reason: 'not_initialized' });
            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
        });

        it('refuses to write its README template into a repository of its derived name', async () => {
            const gitFacade = makeGitFacade();

            await expect(
                makeService(gitFacade).updateMarkdownTemplate(projectWork as never, user as never),
            ).rejects.toThrow('has no repository');

            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
            expect(gitFacade.push).not.toHaveBeenCalled();
        });
    });

    it('keeps the website settings somebody else saved meanwhile', async () => {
        await writeWorksConfig({ settings: { header: { submit_enabled: true } } });
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            pull: jest.fn(() =>
                writeWorksConfig({
                    settings: { header: { submit_enabled: true }, tags_enabled: true },
                }),
            ),
        });
        const service = makeService(gitFacade);
        jest.spyOn(service, 'refreshDataCache').mockResolvedValue(null);

        await service.updateWebsiteSettings(work as never, user as never, {
            header: { pricing_enabled: false },
        });

        const repository = await DataRepository.create(dir);
        const saved = await repository.getConfig();
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(saved.settings).toMatchObject({
            tags_enabled: true,
            header: { submit_enabled: true, pricing_enabled: false },
        });
    });

    it('writes the README template again on top of a push made meanwhile', async () => {
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
        });

        const result = await makeService(gitFacade).updateMarkdownTemplate(
            work as never,
            user as never,
        );

        expect(gitFacade.pull).toHaveBeenCalledTimes(1);
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(result.updated).toBe(true);
    });

    it('answers that the README template is up to date when the pull brought the same one', async () => {
        const gitFacade = makeGitFacade({
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            getStatus: jest
                .fn()
                .mockResolvedValueOnce([{ path: 'markdown/header.md' }])
                .mockResolvedValue([]),
        });

        const result = await makeService(gitFacade).updateMarkdownTemplate(
            work as never,
            user as never,
        );

        expect(gitFacade.push).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ updated: false, reason: 'no_changes' });
    });

    it('commits nothing when only files outside the README template changed', async () => {
        const gitFacade = makeGitFacade({
            getStatus: jest.fn().mockResolvedValue([{ path: 'data/compass/compass.yml' }]),
        });

        const result = await makeService(gitFacade).updateMarkdownTemplate(
            work as never,
            user as never,
        );

        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(result).toMatchObject({ updated: false, reason: 'no_changes' });
    });

    it('stages the header and footer of the README template only', async () => {
        const gitFacade = makeGitFacade();

        await makeService(gitFacade).updateMarkdownTemplate(work as never, user as never);

        expect(gitFacade.addAll).toHaveBeenCalledWith('github', dir, {
            paths: ['markdown/header.md', 'markdown/footer.md'],
        });
    });

    it('commits nothing when the README template is already up to date', async () => {
        const gitFacade = makeGitFacade({ getStatus: jest.fn().mockResolvedValue([]) });

        const result = await makeService(gitFacade).updateMarkdownTemplate(
            work as never,
            user as never,
        );

        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
        expect(result).toMatchObject({ updated: false, reason: 'no_changes' });
    });

    it('keeps a reference somebody kept meanwhile when the processed references are written again', async () => {
        const atlas = referenceTo('https://example.com/atlas');
        const globe = referenceTo('https://example.com/globe');
        const maps = referenceTo('https://example.com/maps');
        await writeReferences([atlas]);
        const gitFacade = makeGitFacade({
            getStatus: jest.fn().mockResolvedValue([{ path: 'references.yml' }]),
            push: jest.fn().mockRejectedValueOnce(new Error(REFUSED)).mockResolvedValue(undefined),
            pull: jest.fn(async () => {
                await writeReferences([atlas, globe]);
            }),
        });

        await keepReferences(gitFacade, [maps]);

        expect(gitFacade.resetBranchTo).toHaveBeenCalledWith('github', dir, 'main', 'sha-0', [
            'references.yml',
        ]);
        expect(gitFacade.push).toHaveBeenCalledTimes(2);
        expect(await readReferences()).toEqual([atlas, globe, maps]);
        expect(gitFacade.addAll).toHaveBeenCalledWith('github', dir, { paths: ['references.yml'] });
    });

    it('commits no processed references the repository already holds', async () => {
        const atlas = referenceTo('https://example.com/atlas');
        await writeReferences([atlas]);
        const gitFacade = makeGitFacade({ getStatus: jest.fn().mockResolvedValue([]) });

        await keepReferences(gitFacade, [atlas]);

        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    it('commits no processed references when only files of another writer changed', async () => {
        const atlas = referenceTo('https://example.com/atlas');
        await writeReferences([atlas]);
        const gitFacade = makeGitFacade({
            getStatus: jest.fn().mockResolvedValue([{ path: 'data/dune/dune.yml' }]),
        });

        await keepReferences(gitFacade, [atlas]);

        expect(gitFacade.commit).not.toHaveBeenCalled();
        expect(gitFacade.push).not.toHaveBeenCalled();
    });

    describe('a sync of imported data', () => {
        const atlas = {
            name: 'Atlas',
            slug: 'atlas',
            description: 'Maps of the world',
            source_url: 'https://atlas.example.com',
            category: 'maps',
            tags: [],
        };
        const imported = { items: [atlas], categories: [{ id: 'maps', name: 'Maps' }], tags: [] };
        const SYNC_FILES = ['.works/works.yml', 'categories.yml', 'data/atlas', 'site.yml'];

        function makeSyncGitFacade(overrides: Record<string, jest.Mock> = {}) {
            return makeGitFacade({
                getMainBranch: jest.fn().mockResolvedValue('main'),
                switchBranch: jest.fn(async (_p: string, _d: string, branch: string) => branch),
                getStatus: jest.fn().mockResolvedValue([{ path: 'data/atlas/atlas.yml' }]),
                ...overrides,
            });
        }

        function makeSyncService(gitFacade: ReturnType<typeof makeGitFacade>) {
            const service = new DataGeneratorService(
                gitFacade as never,
                {} as never,
                { updateWork: jest.fn(), updateLastPullRequest: jest.fn() } as never,
                { writeToDataRepository: jest.fn() } as never,
                {} as never,
            );
            jest.spyOn(service, 'refreshDataCache').mockResolvedValue(null);
            return service;
        }

        function sync(gitFacade: ReturnType<typeof makeGitFacade>, updateWithPullRequest = false) {
            return makeSyncService(gitFacade).updateWithImportedData(
                work as never,
                user as never,
                imported as never,
                { updateWithPullRequest },
            );
        }

        async function teammatePushedAtlas(): Promise<void> {
            await fs.promises.mkdir(path.join(dir, 'data', 'atlas'), { recursive: true });
            await fs.promises.writeFile(
                path.join(dir, 'data', 'atlas', 'atlas.yml'),
                yaml.stringify({ ...atlas, description: 'Pushed by a teammate' }),
                'utf-8',
            );
        }

        it("waits for the Work's turn on the shared copy before it pulls it", async () => {
            const gitFacade = makeSyncGitFacade();
            let endItemCall: () => void = () => undefined;
            const itemCallMayEnd = new Promise<void>((resolve) => {
                endItemCall = resolve;
            });
            const itemCall = inTurnOnSharedCheckout(
                dataCheckoutOf(work as never),
                () => itemCallMayEnd,
            );

            const synced = sync(gitFacade);
            for (let tick = 0; tick < 20; tick += 1) {
                await Promise.resolve();
            }
            const pulledDuringItemCall = gitFacade.cloneOrPull.mock.calls.length;
            endItemCall();
            await itemCall;

            expect(pulledDuringItemCall).toBe(0);
            expect(await synced).toMatchObject({ success: true });
        });

        it('stages the whole checkout and logs a changed file it does not list', async () => {
            const gitFacade = makeSyncGitFacade({
                getStatus: jest
                    .fn()
                    .mockResolvedValue([
                        { path: 'data/atlas/atlas.yml' },
                        { path: 'notes/draft.md' },
                    ]),
            });

            await sync(gitFacade);

            expect(gitFacade.addAll).toHaveBeenCalledWith('github', dir);
            expect(Logger.prototype.warn).toHaveBeenCalledWith(
                expect.stringContaining(
                    '1 changed file(s) it does not list as its own: notes/draft.md',
                ),
            );
        });

        it('takes back its own files only and syncs again on the items the pull brought', async () => {
            const gitFacade = makeSyncGitFacade({
                push: jest
                    .fn()
                    .mockRejectedValueOnce(new Error(REFUSED))
                    .mockResolvedValue(undefined),
                pull: jest.fn(teammatePushedAtlas),
                // The take back removes the item the first try wrote, as the anchor had none.
                resetBranchTo: jest.fn(() =>
                    fs.promises.rm(path.join(dir, 'data', 'atlas'), {
                        recursive: true,
                        force: true,
                    }),
                ),
            });

            const result = await sync(gitFacade);

            expect(gitFacade.resetBranchTo).toHaveBeenCalledWith(
                'github',
                dir,
                'main',
                'sha-0',
                SYNC_FILES,
            );
            expect(gitFacade.push).toHaveBeenCalledTimes(2);
            expect(gitFacade.commit).toHaveBeenLastCalledWith(
                'github',
                dir,
                'sync: 0 new, 1 updated items',
                AUTHOR,
            );
            expect(result).toMatchObject({
                success: true,
                stats: { newItemsCount: 0, updatedItemsCount: 1 },
            });
        });

        it('commits and takes back nothing when the checkout is left as it was', async () => {
            const gitFacade = makeSyncGitFacade({ getStatus: jest.fn().mockResolvedValue([]) });

            const result = await sync(gitFacade);

            expect(gitFacade.commit).not.toHaveBeenCalled();
            expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
            expect(result).toMatchObject({ success: true, prUpdate: null });
        });

        it('pushes a sync sent as a pull request once, on its new branch', async () => {
            const gitFacade = makeSyncGitFacade({
                push: jest.fn().mockRejectedValue(new Error(REFUSED)),
            });

            const result = await sync(gitFacade, true);

            expect(gitFacade.switchBranch).toHaveBeenLastCalledWith(
                'github',
                dir,
                expect.stringMatching(/^sync-\d+$/),
                true,
            );
            expect(gitFacade.push).toHaveBeenCalledTimes(1);
            expect(gitFacade.pull).not.toHaveBeenCalled();
            expect(gitFacade.resetBranchTo).not.toHaveBeenCalled();
            expect(result).toMatchObject({ success: false });
        });
    });
});
