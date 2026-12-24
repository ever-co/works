import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../website-generator/__tests__/website-update.git-backend.fixture';
import { DataGeneratorService } from './data-generator.service';

/**
 * Saves of one Work's data in one API process, one after the other on the shared copy of the data
 * repository, while somebody else pushes to it, so the push of one of them is refused.
 *
 * The real `GitFacadeService` and `GitOperations` run against a bare repository served by
 * `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

type GitStepHooks = {
    beforeCommit?: () => Promise<void>;
    afterReset?: () => void;
    beforePush?: () => Promise<void>;
};

/** A promise the test opens by hand. */
function gate() {
    let open: () => void = () => undefined;
    const passed = new Promise<void>((resolve) => {
        open = resolve;
    });
    return { open: () => open(), passed };
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

(hasGit ? describe : describe.skip)(
    'DataGeneratorService, two saves in one process while a push is refused',
    () => {
        const work = {
            id: 'work-1',
            slug: 'field-notes',
            name: 'Field Notes',
            kind: 'directory',
            user: { id: 'owner-1' },
            gitProvider: 'github',
            getDataRepo: () => DATA.repo,
            getRepoOwner: () => DATA.owner,
            resolveCommitter: () => AUTHOR,
        };
        const user = { id: 'user-1' };

        let root: string;
        let server: Server;
        let remotes: BareRemotes;
        /** The git layer of the API process: every service made here shares its folders. */
        let ops: GitOperations;
        let somebodyElse: GitOperations;
        /** Whether somebody else pushes to the repository right before the next push. */
        let pushesFirst: boolean;

        async function pushElsewhere(): Promise<void> {
            const dir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.writeFile(path.join(dir, 'README.md'), 'field notes, edited\n');
            await somebodyElse.add(dir, '.');
            await somebodyElse.commit(dir, 'Edit the README', AUTHOR);
            await somebodyElse.push({ dir, token: 'token' });
        }

        /** A data service of the API process, with `hooks` run around its git steps. */
        function makeService(
            hooks: GitStepHooks = {},
            workOperations: object = {},
            worksConfigWriter: object = {},
        ): DataGeneratorService {
            const facade = new GitFacadeService(
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
            const push = facade.push.bind(facade);
            const commit = facade.commit.bind(facade);
            const resetBranchTo = facade.resetBranchTo.bind(facade);
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
                getPlugin: async () => ops,
                push: async (...args: Parameters<GitFacadeService['push']>) => {
                    await hooks.beforePush?.();
                    if (pushesFirst) {
                        pushesFirst = false;
                        await pushElsewhere();
                    }
                    return push(...args);
                },
                commit: async (...args: Parameters<GitFacadeService['commit']>) => {
                    await hooks.beforeCommit?.();
                    return commit(...args);
                },
                resetBranchTo: async (...args: Parameters<GitFacadeService['resetBranchTo']>) => {
                    await resetBranchTo(...args);
                    hooks.afterReset?.();
                },
            });
            return new DataGeneratorService(
                facade,
                {} as never,
                workOperations as never,
                worksConfigWriter as never,
                {} as never,
            );
        }

        /** A file of the repository as its `main` holds it. */
        function published(file: string): string {
            return runGit(['show', `main:${file}`], remotes.dir(DATA));
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-data-refused-push-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', { 'README.md': 'field notes\n' });
            pushesFirst = false;

            server = await serveGitHttpBackend(remotes.gitRoot);
            const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            const makeOps = (name: string) =>
                new GitOperations(
                    () => ({ username: 'x-access-token', password: 'token' }),
                    (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
                    { baseDir: path.join(root, name) },
                );
            ops = makeOps('api');
            somebodyElse = makeOps('somebody-else');
        });

        afterEach(async () => {
            jest.restoreAllMocks();
            await new Promise((resolve) => server.close(resolve));
            await fs.promises.rm(root, { recursive: true, force: true });
        });

        it('saves the tags of a Work only once its save of categories is pushed', async () => {
            const steps: string[] = [];
            const categoriesAdded = gate();
            const categoriesService = makeService({
                beforeCommit: async () => {
                    categoriesAdded.open();
                    await delay(300);
                    steps.push('categories committed');
                },
            });
            const tagsService = makeService({
                beforeCommit: async () => {
                    steps.push('tags committed');
                },
            });

            const categories = categoriesService.saveCategories(
                work as never,
                user as never,
                [{ id: 'maps', name: 'Maps' }] as never,
            );
            await categoriesAdded.passed;
            const tags = tagsService.saveTags(
                work as never,
                user as never,
                [{ id: 'coasts', name: 'Coasts' }] as never,
            );
            await Promise.all([categories, tags]);

            expect(steps).toEqual(['categories committed', 'tags committed']);
            expect(published('tags.yml')).toContain('Coasts');
            expect(published('categories.yml')).toContain('Maps');
        });

        it('leaves what another writer has not committed out of a save of tags', async () => {
            const dir = await ops.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.mkdir(path.join(dir, 'data', 'dune'), { recursive: true });
            await fs.promises.writeFile(path.join(dir, 'data', 'dune', 'dune.yml'), 'name: Dune\n');

            await makeService().saveTags(
                work as never,
                user as never,
                [{ id: 'coasts', name: 'Coasts' }] as never,
            );

            const lastCommit = runGit(
                ['show', '--name-only', '--format=', 'main'],
                remotes.dir(DATA),
            );
            expect(lastCommit.split('\n')).toEqual(['tags.yml']);
            expect(fs.existsSync(path.join(dir, 'data', 'dune', 'dune.yml'))).toBe(true);
        });

        it('takes back the refused save of tags for its file only, then saves it on top', async () => {
            const tookBack = gate();
            const service = makeService({ afterReset: () => tookBack.open() });
            pushesFirst = true;

            await service.saveTags(
                work as never,
                user as never,
                [{ id: 'coasts', name: 'Coasts' }] as never,
            );
            await tookBack.passed;

            expect(published('README.md')).toContain('field notes, edited');
            expect(published('tags.yml')).toContain('Coasts');
        });

        it('takes back a refused sync for its own files only, then syncs on top', async () => {
            const dir = await ops.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.writeFile(path.join(dir, 'notes.md'), 'draft\n');
            const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
            const service = makeService(
                {},
                { updateWork: jest.fn(), updateLastPullRequest: jest.fn() },
                { writeToDataRepository: jest.fn() },
            );
            jest.spyOn(service, 'refreshDataCache').mockResolvedValue(null);
            pushesFirst = true;

            const result = await service.updateWithImportedData(
                work as never,
                user as never,
                {
                    items: [
                        {
                            name: 'Atlas',
                            slug: 'atlas',
                            description: 'Maps of the world',
                            source_url: 'https://atlas.example.com',
                            category: 'maps',
                            tags: [],
                        },
                    ],
                    categories: [{ id: 'maps', name: 'Maps' }],
                    tags: [],
                } as never,
                { updateWithPullRequest: false },
            );

            expect(result).toMatchObject({ success: true });
            expect(published('README.md')).toContain('field notes, edited');
            expect(published('data/atlas/atlas.yml')).toContain('Atlas');
            expect(published('categories.yml')).toContain('Maps');
            // Staged with the sync, as the whole checkout is, and named in the log.
            expect(published('notes.md')).toContain('draft');
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('notes.md'));
        });
    },
);
