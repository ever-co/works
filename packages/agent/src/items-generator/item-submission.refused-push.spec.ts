import * as fs from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import type { MutableItemData } from '@ever-works/contracts';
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

type OtherItem = { name: string; slug: string; source_url: string; description?: string };

const ATLAS: OtherItem = { name: 'Atlas', slug: 'atlas', source_url: 'https://example.com/atlas' };
const GLOBE: OtherItem = { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' };
const MAP: OtherItem = { name: 'Map', slug: 'map', source_url: 'https://example.com/map' };

type GitStepHooks = {
    beforeCommit?: () => Promise<void>;
    afterReset?: () => void;
    beforePush?: () => Promise<void>;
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
                name: other.name,
                description: other.description ?? `About ${other.name}`,
                source_url: other.source_url,
                category: 'notes',
                tags: [],
                featured: false,
                slug: other.slug,
                images: [],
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

            const made = new ItemSubmissionService(facade, {
                isAvailable: () => false,
                capture: jest.fn(),
            } as never);
            jest.spyOn((made as any).logger, 'error').mockImplementation(() => undefined);
            jest.spyOn((made as any).logger, 'warn').mockImplementation(() => undefined);
            jest.spyOn((made as any).logger, 'log').mockImplementation(() => undefined);
            return made;
        }

        function submit(name: string, sourceUrl: string, by = service) {
            const item = {
                name,
                description: `About ${name}`,
                source_url: sourceUrl,
                category: 'notes',
                pay_and_publish_now: true,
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

        /** The slugs of the items on the repository's `main`. */
        function publishedSlugs(): string[] {
            return runGit(['ls-tree', '-r', '--name-only', 'main'], remotes.dir(DATA))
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

        it('keeps an item another submission of the Work is writing while a push is taken back', async () => {
            const compassAdded = gate();
            const atlasTookBack = gate();
            const atlasDone = gate();
            const compassService = makeService({
                beforeCommit: async () => {
                    compassAdded.open();
                    await atlasTookBack.passed;
                },
                beforePush: () => atlasDone.passed,
            });
            const atlasService = makeService({ afterReset: () => atlasTookBack.open() });

            const compass = submit('Compass', 'https://example.com/compass', compassService);
            await compassAdded.passed;
            pushedFirst = [
                { name: 'Globe', slug: 'globe', source_url: 'https://example.com/globe' },
            ];
            const atlas = await submit('Atlas', 'https://example.com/atlas', atlasService);
            atlasTookBack.open();
            atlasDone.open();

            expect((await compass).status).toBe('success');
            expect(atlas.status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'globe']);
        });

        /**
         * Holds Compass's submission between its add and its commit until `change` has taken back
         * its refused push, and Compass's push until `change` is done.
         */
        async function submitCompassWhile(change: (by: ItemSubmissionService) => Promise<unknown>) {
            const compassAdded = gate();
            const tookBack = gate();
            const changed = gate();
            const compassService = makeService({
                beforeCommit: async () => {
                    compassAdded.open();
                    await tookBack.passed;
                },
                beforePush: () => changed.passed,
            });
            const changeService = makeService({ afterReset: () => tookBack.open() });

            const compass = submit('Compass', 'https://example.com/compass', compassService);
            await compassAdded.passed;
            const result = await change(changeService);
            tookBack.open();
            changed.open();
            return { compass: await compass, result };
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

            const { compass, result } = await submitCompassWhile((by) => {
                pushedFirst = [GLOBE];
                return remove('atlas', by);
            });

            expect(compass.status).toBe('success');
            expect((result as { status: string }).status).toBe('success');
            expect(publishedSlugs()).toEqual(['compass', 'globe']);
        });

        it('keeps an item another submission is writing while a refused update is taken back', async () => {
            await pushElsewhere(ATLAS);

            const { compass, result } = await submitCompassWhile((by) => {
                pushedFirst = [GLOBE];
                return feature('atlas', by);
            });

            expect(compass.status).toBe('success');
            expect((result as { status: string }).status).toBe('success');
            expect(publishedSlugs()).toEqual(['atlas', 'compass', 'globe']);
            expect(publishedItem('atlas')).toContain('featured: true');
        });
    },
);
