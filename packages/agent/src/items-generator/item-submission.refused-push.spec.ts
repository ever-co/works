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
    },
);
