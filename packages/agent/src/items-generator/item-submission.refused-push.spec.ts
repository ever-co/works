import * as fs from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import type { ItemData, MutableItemData } from '@ever-works/contracts';
import { GitFacadeService } from '../facades/git.facade';
import { DataRepository } from '../generators/data-generator/data-repository';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { ItemSubmissionService } from './item-submission.service';

/**
 * A new item published straight to `main` while somebody else pushes to the data repository between
 * the submission's pull and its push, so the push is refused. The refused item used to stay as a
 * commit in the checkout, and the next push from it published that item with the next one.
 *
 * The real `GitFacadeService` and `GitOperations` run against a bare repository served by
 * `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

type OtherItem = Pick<ItemData, 'name' | 'slug' | 'source_url'> & Partial<MutableItemData>;

const ATLAS: OtherItem = { name: 'Atlas', slug: 'atlas', source_url: 'https://example.com/atlas' };
const GLOBE: OtherItem = { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' };
const MAP: OtherItem = { name: 'Map', slug: 'map', source_url: 'https://example.com/map' };

type GitStepHooks = {
    beforeCommit?: () => Promise<void>;
    afterReset?: () => void;
    beforePush?: () => Promise<void>;
    afterRefusal?: () => Promise<void>;
};

/**
 * A server in front of `backend` that runs `beforeReceive` when a push reaches it, after the push
 * read the branches and before the server takes its commits.
 */
function serveInFrontOf(backend: Server, beforeReceive: () => Promise<void>): Promise<Server> {
    const backendPort = (backend.address() as AddressInfo).port;
    const front = createServer(async (incoming, answer) => {
        const url = incoming.url ?? '';
        const isPush = incoming.method === 'POST' && url.endsWith('/git-receive-pack');
        if (isPush) {
            await beforeReceive();
        }
        const passedOn = request(
            {
                host: '127.0.0.1',
                port: backendPort,
                path: url,
                method: incoming.method,
                headers: incoming.headers,
            },
            (reply) => {
                answer.writeHead(reply.statusCode ?? 502, reply.headers);
                reply.pipe(answer);
            },
        );
        incoming.pipe(passedOn);
    });
    return new Promise((resolve) => front.listen(0, '127.0.0.1', () => resolve(front)));
}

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
    'ItemSubmissionService, a push refused because somebody pushed first',
    () => {
        const work = {
            id: 'work-1',
            slug: 'field-notes',
            user: { id: 'owner-1' },
            gitProvider: 'github',
            getDataRepo: () => DATA.repo,
            getRepoOwner: () => DATA.owner,
            resolveCommitter: () => AUTHOR,
        };

        let root: string;
        let server: Server;
        let remotes: BareRemotes;
        /** The git layer reaching the repositories at `url`, with folders named `name`. */
        let makeOps: (name: string, url?: string) => GitOperations;
        let somebodyElse: GitOperations;
        let service: ItemSubmissionService;
        /** The git layer of the API process: every service made here shares its folders. */
        let ops: GitOperations;
        /** What somebody else pushes right before each of the next pushes of the submission. */
        let pushedFirst: OtherItem[];

        async function pushElsewhere(other: OtherItem): Promise<void> {
            const dir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            const data = await DataRepository.create(dir);
            const item: MutableItemData = {
                description: `About ${other.name}`,
                category: 'notes',
                tags: [],
                featured: false,
                images: [],
                ...other,
            };
            await data.createItemDir(item);
            await data.writeItem(item);
            await somebodyElse.add(dir, '.');
            await somebodyElse.commit(dir, `Add ${other.name}`, AUTHOR);
            await somebodyElse.push({ dir, token: 'token' });
        }

        /** A submission service of the API process, with `hooks` run around its git steps. */
        function makeService(hooks: GitStepHooks = {}): ItemSubmissionService {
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
                    const other = pushedFirst.shift();
                    if (other) {
                        await pushElsewhere(other);
                    }
                    try {
                        return await push(...args);
                    } catch (error) {
                        await hooks.afterRefusal?.();
                        throw error;
                    }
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

            const made = new ItemSubmissionService(facade, {
                isAvailable: () => false,
                capture: jest.fn(),
            } as never);
            jest.spyOn((made as any).logger, 'error').mockImplementation(() => undefined);
            jest.spyOn((made as any).logger, 'warn').mockImplementation(() => undefined);
            jest.spyOn((made as any).logger, 'log').mockImplementation(() => undefined);
            return made;
        }

        function submit(
            name: string,
            sourceUrl: string,
            by = service,
            more: Record<string, unknown> = {},
        ) {
            const item = {
                name,
                description: `About ${name}`,
                source_url: sourceUrl,
                category: 'notes',
                pay_and_publish_now: true,
                ...more,
            };
            return by.submitItem(work as never, { id: 'user-1' } as never, item as never);
        }

        function remove(slug: string, by = service) {
            return by.removeItem(
                work as never,
                { id: 'user-1' } as never,
                { item_slug: slug } as never,
            );
        }

        function feature(slug: string, by = service) {
            return by.updateItem(
                work as never,
                { id: 'user-1' } as never,
                { item_slug: slug, featured: true } as never,
            );
        }

        function featureWithSource(slug: string, sourceUrl: string) {
            return service.updateItem(
                work as never,
                { id: 'user-1' } as never,
                { item_slug: slug, featured: true, source_url: sourceUrl } as never,
            );
        }

        /** The item's file as the repository's `main` holds it. */
        function publishedItem(slug: string): string {
            return runGit(['show', `main:data/${slug}/${slug}.yml`], remotes.dir(DATA));
        }

        /** The copy of the data repository that the API process's calls share. */
        function sharedCopy(): string {
            return ops.getLocalDir(DATA.owner, DATA.repo);
        }

        /** Write `files` into the shared copy, as another writer of the process does. */
        async function writeInSharedCopy(files: Record<string, string>): Promise<void> {
            for (const [file, content] of Object.entries(files)) {
                const target = path.join(sharedCopy(), file);
                await fs.promises.mkdir(path.dirname(target), { recursive: true });
                await fs.promises.writeFile(target, content, 'utf-8');
            }
        }

        /** The files under `folder`, none when it is missing. */
        function filesUnder(folder: string): string[] {
            if (!fs.existsSync(folder)) {
                return [];
            }
            return fs.readdirSync(folder, { recursive: true }).map(String);
        }

        /** The slugs of the items on the repository's `branch`. */
        function publishedSlugs(branch = 'main'): string[] {
            return runGit(['ls-tree', '-r', '--name-only', branch], remotes.dir(DATA))
                .split('\n')
                .filter((file) => /^data\/.+\.yml$/.test(file))
                .map((file) => path.basename(file, '.yml'))
                .sort();
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-item-refused-push-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', { 'README.md': 'field notes\n' });
            pushedFirst = [];

            server = await serveGitHttpBackend(remotes.gitRoot);
            const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            makeOps = (name: string, url = baseUrl) =>
                new GitOperations(
                    () => ({ username: 'x-access-token', password: 'token' }),
                    (owner, repo) => `${url}/${owner}/${repo}.git`,
                    { baseDir: path.join(root, name) },
                );
            ops = makeOps('api');
            somebodyElse = makeOps('somebody-else');
            service = makeService();
        });

        afterEach(async () => {
            jest.restoreAllMocks();
            await new Promise((resolve) => server.close(resolve));
            await fs.promises.rm(root, { recursive: true, force: true });
        });

        it('publishes the item on top of the one pushed meanwhile', async () => {
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
            ];

            const result = await submit('Atlas', 'https://example.com/atlas');

            expect(result.status).toBe('success');
            expect(result.item_slug).toBe('atlas');
            expect(publishedSlugs()).toEqual(['atlas', 'globe']);
        });

        it('takes the next free slug when the item pushed meanwhile took it', async () => {
            pushedFirst = [
                { name: 'Atlas', slug: 'atlas', source_url: 'https://example.com/other' },
            ];

            const result = await submit('Atlas', 'https://example.com/atlas');

            expect(result.status).toBe('success');
            expect(result.item_slug).toBe('atlas-2');
            expect(publishedSlugs()).toEqual(['atlas', 'atlas-2']);
        });

        it('keeps the fields somebody gave the replaced item meanwhile', async () => {
            const atlas = { name: 'Atlas', slug: 'atlas', source_url: 'https://example.com/atlas' };
            pushedFirst = [{ ...atlas, tags: ['maps'], collection: 'europe' }];

            const result = await submit('Atlas', 'https://example.com/new', service, {
                slug: 'atlas',
                replace_existing: true,
            });

            expect(result).toMatchObject({ status: 'success', replaced: true });
            const published = runGit(['show', 'main:data/atlas/atlas.yml'], remotes.dir(DATA));
            expect(published).toContain('https://example.com/new');
            expect(published).toContain('maps');
            expect(published).toContain('collection: europe');
        });

        it('publishes the item when the branch moved while its push was on its way', async () => {
            let movedOnce = false;
            const front = await serveInFrontOf(server, async () => {
                if (movedOnce) {
                    return;
                }
                movedOnce = true;
                await pushElsewhere({
                    name: 'Globe',
                    slug: 'globe',
                    source_url: 'https://example.com/globe',
                });
            });
            ops = makeOps(
                'api-behind-front',
                `http://127.0.0.1:${(front.address() as AddressInfo).port}`,
            );

            try {
                const result = await submit('Atlas', 'https://example.com/atlas');

                expect(result.status).toBe('success');
                expect(publishedSlugs()).toEqual(['atlas', 'globe']);
            } finally {
                front.closeAllConnections();
                await new Promise((resolve) => front.close(resolve));
            }
        });

        it('does not publish a refused item later with the next one', async () => {
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
                { name: 'Map', slug: 'map', source_url: 'https://example.com/map' },
            ];

            const refused = await submit('Atlas', 'https://example.com/atlas');
            pushedFirst = [];
            const next = await submit('Compass', 'https://example.com/compass');

            expect(refused.status).toBe('error');
            expect(next.status).toBe('success');
            expect(publishedSlugs()).toEqual(['compass', 'globe', 'map']);
        });

        it('removes an item on top of the one pushed meanwhile', async () => {
            await pushElsewhere(ATLAS);
            pushedFirst = [GLOBE];

            const result = await remove('atlas');

            expect(result.status).toBe('success');
            expect(publishedSlugs()).toEqual(['globe']);
        });

        it('does not remove an item later with the next one when its removal was refused', async () => {
            await pushElsewhere(ATLAS);
            pushedFirst = [GLOBE, MAP];

            const refused = await remove('atlas');
            pushedFirst = [];
            const next = await submit('Compass', 'https://example.com/compass');

            expect(refused.status).toBe('error');
            expect(next.status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'globe', 'map']);
        });

        it('updates an item on top of the change somebody else pushed to it meanwhile', async () => {
            await pushElsewhere(ATLAS);
            pushedFirst = [{ ...ATLAS, description: 'Maps of every coast' }];

            const result = await feature('atlas');

            expect(result.status).toBe('success');
            expect(publishedItem('atlas')).toContain('featured: true');
            expect(publishedItem('atlas')).toContain('Maps of every coast');
        });

        it('edits the tags of an item on top of the order a teammate gave it meanwhile', async () => {
            await pushElsewhere(ATLAS);
            pushedFirst = [{ ...ATLAS, order: 7 }];

            const result = await service.updateItem(
                work as never,
                { id: 'user-1' } as never,
                { item_slug: 'atlas', tags: ['Maps', 'Travel'] } as never,
            );

            expect(result.status).toBe('success');
            expect(publishedItem('atlas')).toContain('order: 7');
            expect(publishedItem('atlas')).toMatch(/tags:\s+- Maps\s+- Travel/);
        });

        it('keeps an item another submission of the Work is writing while a push is taken back', async () => {
            const steps: string[] = [];
            const compassAdded = gate();
            const atlasTookBack = gate();
            let globeSent = false;
            const compassService = makeService({
                beforeCommit: async () => {
                    compassAdded.open();
                    // Atlas waits for its turn now, so its take back never comes before this commit.
                    await Promise.race([atlasTookBack.passed, delay(2_000)]);
                    steps.push('Compass committed');
                },
            });
            const atlasService = makeService({
                beforePush: async () => {
                    if (!globeSent) {
                        globeSent = true;
                        pushedFirst.push({
                            name: 'Globe',
                            slug: 'globe',
                            source_url: 'https://example.com/globe',
                        });
                    }
                },
                afterReset: () => {
                    steps.push('Atlas taken back');
                    atlasTookBack.open();
                },
            });

            const compass = submit('Compass', 'https://example.com/compass', compassService);
            await compassAdded.passed;
            const atlas = submit('Atlas', 'https://example.com/atlas', atlasService);

            expect((await compass).status).toBe('success');
            expect((await atlas).status).toBe('success');
            expect(steps).toEqual(['Compass committed', 'Atlas taken back']);
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'globe']);
        });

        it('leaves what another writer of the copy has not committed yet when a push is taken back', async () => {
            const categories = '- id: notes\n  name: Notes\n';
            const otherDir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.writeFile(path.join(otherDir, 'categories.yml'), categories, 'utf-8');
            await somebodyElse.add(otherDir, 'categories.yml');
            await somebodyElse.commit(otherDir, 'Add the categories', AUTHOR);
            await somebodyElse.push({ dir: otherDir, token: 'token' });

            const generation = {
                'categories.yml': `${categories}- id: maps\n  name: Maps\n`,
                'data/dune/dune.yml': 'name: Dune\nsource_url: https://example.com/dune\n',
            };
            const service = makeService({
                beforeCommit: async () => {
                    await writeInSharedCopy(generation);
                    await ops.add(sharedCopy(), 'data/dune');
                },
                beforePush: async () => {
                    throw new Error('HTTP Error: 403 Forbidden');
                },
            });

            const result = await submit('Atlas', 'https://example.com/atlas', service);

            expect(result.status).toBe('error');
            // isomorphic-git's checkout leaves the emptied folder; the data repository skips it.
            expect(filesUnder(path.join(sharedCopy(), 'data', 'atlas'))).toEqual([]);
            await expect(
                fs.promises.readFile(path.join(sharedCopy(), 'categories.yml'), 'utf-8'),
            ).resolves.toBe(generation['categories.yml']);
            await expect(
                fs.promises.readFile(path.join(sharedCopy(), 'data/dune/dune.yml'), 'utf-8'),
            ).resolves.toBe(generation['data/dune/dune.yml']);
            expect(runGit(['status', '--porcelain', 'data/dune'], sharedCopy())).toBe(
                'A  data/dune/dune.yml',
            );
        });

        it('commits the item folder only, leaving what another writer of the copy has not committed', async () => {
            await submit('Compass', 'https://example.com/compass');
            const generation = {
                'categories.yml': '- id: notes\n  name: Notes\n',
                'data/dune/dune.yml': 'name: Dune\nsource_url: https://example.com/dune\n',
            };
            await writeInSharedCopy(generation);

            const result = await submit('Atlas', 'https://example.com/atlas');

            const committed = runGit(
                ['show', '--name-only', '--format=', 'refs/heads/main'],
                remotes.dir(DATA),
            );
            expect(result.status).toBe('success');
            expect(committed.split('\n').sort()).toEqual([
                'data/atlas/atlas.md',
                'data/atlas/atlas.yml',
            ]);
            expect(runGit(['status', '--porcelain', '--untracked-files=all'], sharedCopy())).toBe(
                ['?? categories.yml', '?? data/dune/dune.yml'].join('\n'),
            );
        });

        it('publishes the default settings the first item of a repository without them wrote', async () => {
            const result = await submit('Compass', 'https://example.com/compass');

            const committed = runGit(
                ['show', '--name-only', '--format=', 'refs/heads/main'],
                remotes.dir(DATA),
            );
            expect(result.status).toBe('success');
            expect(committed.split('\n').sort()).toEqual([
                '.works/works.yml',
                'data/compass/compass.md',
                'data/compass/compass.yml',
            ]);
            expect(runGit(['status', '--porcelain', '--untracked-files=all'], sharedCopy())).toBe(
                '',
            );
        });

        it('writes the default settings again when a refused first item is written again', async () => {
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
            ];

            const result = await submit('Compass', 'https://example.com/compass');

            const files = runGit(['ls-tree', '-r', '--name-only', 'main'], remotes.dir(DATA));
            expect(result.status).toBe('success');
            expect(files.split('\n')).toContain('.works/works.yml');
            expect(runGit(['status', '--porcelain', '--untracked-files=all'], sharedCopy())).toBe(
                '',
            );
        });

        it('leaves the settings a generation wrote between two refused tries where they are', async () => {
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
                { name: 'Map', slug: 'map', source_url: 'https://example.com/map' },
            ];
            const generationSettings = 'site:\n  name: Field notes of the generation\n';
            const settingsFile = () => path.join(sharedCopy(), '.works', 'works.yml');
            let isWritten = false;
            const service = makeService({
                afterReset: () => {
                    if (isWritten) {
                        return;
                    }
                    isWritten = true;
                    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
                    fs.writeFileSync(settingsFile(), generationSettings, 'utf-8');
                },
            });

            const result = await submit('Compass', 'https://example.com/compass', service);

            expect(result.status).toBe('error');
            await expect(fs.promises.readFile(settingsFile(), 'utf-8')).resolves.toBe(
                generationSettings,
            );
        });

        it('pushes the item again with the commit another writer made on top of it in the copy', async () => {
            let generationCommit: string | null = null;
            const service = makeService({
                beforePush: async () => {
                    const hasCommitted = generationCommit !== null;
                    if (hasCommitted) {
                        return;
                    }
                    await writeInSharedCopy({
                        'data/dune/dune.yml':
                            'name: Dune\nsource_url: https://example.com/dune\ncategory: notes\n',
                    });
                    await ops.add(sharedCopy(), 'data/dune');
                    generationCommit = await ops.commit(sharedCopy(), 'Add Dune', AUTHOR);
                },
            });
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
            ];

            const result = await submit('Atlas', 'https://example.com/atlas', service);

            expect(result.status).toBe('success');
            expect(generationCommit).not.toBeNull();
            expect(publishedSlugs()).toEqual(['atlas', 'dune', 'globe']);
            expect(runGit(['rev-list', '--count', '--merges', 'main'], remotes.dir(DATA))).toBe(
                '1',
            );
        });

        it('pushes the item again when a reader pulled what was pushed meanwhile on top of it', async () => {
            let hasPulled = false;
            const service = makeService({
                afterRefusal: async () => {
                    if (hasPulled) {
                        return;
                    }
                    hasPulled = true;
                    await ops.pull(sharedCopy(), 'token', AUTHOR);
                },
            });
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
            ];

            const result = await submit('Atlas', 'https://example.com/atlas', service);

            expect(result.status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'globe']);
            expect(runGit(['rev-list', '--count', '--merges', 'main'], remotes.dir(DATA))).toBe(
                '1',
            );
        });

        it('pushes along a commit a stopped process left in the copy before its push', async () => {
            await submit('Compass', 'https://example.com/compass');
            await writeInSharedCopy({
                'data/dune/dune.yml':
                    'name: Dune\nsource_url: https://example.com/dune\ncategory: notes\n',
            });
            await ops.add(sharedCopy(), 'data/dune');
            await ops.commit(sharedCopy(), 'Add Dune', AUTHOR);

            const result = await submit('Atlas', 'https://example.com/atlas');

            expect(result.status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'dune']);
        });

        it('publishes the first item of an empty repository after a refused push, and nothing later', async () => {
            runGit(['update-ref', '-d', 'refs/heads/main'], remotes.dir(DATA));
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
                { name: 'Map', slug: 'map', source_url: 'https://example.com/map' },
            ];

            const refused = await submit('Atlas', 'https://example.com/atlas');
            pushedFirst = [];
            const next = await submit('Compass', 'https://example.com/compass');

            // A clone of a repository without a commit is on master whatever was asked, so the
            // items may land on more than one branch here: none of them may hold Atlas.
            const published = remotes.branches(DATA).flatMap((branch) => publishedSlugs(branch));
            expect(refused.status).toBe('error');
            expect(next.status).toBe('success');
            expect(published.sort()).toEqual(['compass', 'globe', 'map']);
        });

        /**
         * Runs `change` while Compass's submission is between its add and its commit, with
         * `pushedMeanwhile` pushed right before the change's first push. The change waits for
         * Compass's turn on the shared copy, so its take back comes after Compass's commit.
         */
        async function submitCompassWhile(
            change: (by: ItemSubmissionService) => Promise<unknown>,
            pushedMeanwhile: OtherItem,
        ) {
            const steps: string[] = [];
            const compassAdded = gate();
            const tookBack = gate();
            let isPushedMeanwhile = false;
            const compassService = makeService({
                beforeCommit: async () => {
                    compassAdded.open();
                    await Promise.race([tookBack.passed, delay(2_000)]);
                    steps.push('Compass committed');
                },
            });
            const changeService = makeService({
                beforePush: async () => {
                    if (isPushedMeanwhile) {
                        return;
                    }
                    isPushedMeanwhile = true;
                    pushedFirst.push(pushedMeanwhile);
                },
                afterReset: () => {
                    steps.push('change taken back');
                    tookBack.open();
                },
            });

            const compass = submit('Compass', 'https://example.com/compass', compassService);
            await compassAdded.passed;
            const result = await change(changeService);
            return { compass: await compass, result, steps };
        }

        it('does not check a source again that somebody else moved to the same address meanwhile', async () => {
            const moved = 'https://example.com/atlas-world';
            await pushElsewhere(ATLAS);
            pushedFirst = [{ ...ATLAS, source_url: moved }];

            const result = await featureWithSource('atlas', moved);

            expect(result.status).toBe('success');
            expect(publishedItem('atlas')).toContain('featured: true');
            expect(publishedItem('atlas')).toContain(moved);
            expect(publishedItem('atlas')).not.toContain('unchecked');
            expect(runGit(['log', '-1', '--format=%s', 'main'], remotes.dir(DATA))).toContain(
                'Update Atlas metadata',
            );
        });

        it('keeps an item another submission is writing while a refused removal is taken back', async () => {
            await pushElsewhere(ATLAS);

            const { compass, result, steps } = await submitCompassWhile(
                (by) => remove('atlas', by),
                GLOBE,
            );

            expect(steps).toEqual(['Compass committed', 'change taken back']);
            expect(compass.status).toBe('success');
            expect((result as { status: string }).status).toBe('success');
            expect(publishedSlugs()).toEqual(['compass', 'globe']);
        });

        it('keeps an item another submission is writing while a refused update is taken back', async () => {
            await pushElsewhere(ATLAS);

            const { compass, result, steps } = await submitCompassWhile(
                (by) => feature('atlas', by),
                GLOBE,
            );

            expect(steps).toEqual(['Compass committed', 'change taken back']);
            expect(compass.status).toBe('success');
            expect((result as { status: string }).status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'globe']);
            expect(publishedItem('atlas')).toContain('featured: true');
        });

        /** The files the last commit on the repository's `main` changed. */
        function lastCommitFiles(): string[] {
            return runGit(
                ['show', '--name-only', '--format=', 'refs/heads/main'],
                remotes.dir(DATA),
            )
                .split('\n')
                .sort();
        }

        /** A generation's files, one of them in a folder whose name starts like Compass's. */
        const UNFINISHED_GENERATION = {
            'categories.yml': '- id: notes\n  name: Notes\n',
            'data/compass-2/compass-2.yml':
                'name: Compass 2\nsource_url: https://example.com/compass-2\n',
            'data/dune/dune.yml': 'name: Dune\nsource_url: https://example.com/dune\n',
        };
        const UNFINISHED_STATUS = [
            '?? categories.yml',
            '?? data/compass-2/compass-2.yml',
            '?? data/dune/dune.yml',
        ].join('\n');

        it('commits the removal of the item folder only, leaving what another writer has not committed', async () => {
            await submit('Compass', 'https://example.com/compass');
            await writeInSharedCopy(UNFINISHED_GENERATION);

            const result = await remove('compass');

            expect(result.status).toBe('success');
            expect(lastCommitFiles()).toEqual([
                'data/compass/compass.md',
                'data/compass/compass.yml',
            ]);
            expect(publishedSlugs()).toEqual([]);
            expect(runGit(['status', '--porcelain', '--untracked-files=all'], sharedCopy())).toBe(
                UNFINISHED_STATUS,
            );
        });

        it('commits the edit of the item folder only, leaving what another writer has not committed', async () => {
            await submit('Compass', 'https://example.com/compass');
            await writeInSharedCopy(UNFINISHED_GENERATION);

            const result = await feature('compass');

            expect(result.status).toBe('success');
            expect(lastCommitFiles()).toEqual(['data/compass/compass.yml']);
            expect(publishedItem('compass')).toContain('featured: true');
            expect(runGit(['status', '--porcelain', '--untracked-files=all'], sharedCopy())).toBe(
                UNFINISHED_STATUS,
            );
        });
    },
);
