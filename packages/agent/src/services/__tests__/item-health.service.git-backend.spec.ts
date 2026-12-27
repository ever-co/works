// The dynamic `import('check-links')` of `loadChecker()` resolves to this double.
const checkLinksMock = jest.fn();
jest.mock(
    'check-links',
    () => ({
        __esModule: true,
        default: checkLinksMock,
    }),
    { virtual: true },
);

import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'yaml';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { DataRepository } from '../../generators/data-generator/data-repository';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { ItemHealthService } from '../item-health.service';

/**
 * An item health check of one Work whose only item gets another address from a teammate while
 * its link is checked. The real `GitFacadeService` and `GitOperations` run against a bare
 * repository served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };
const ITEM_FILE = 'data/atlas/atlas.yml';
const OLD_ADDRESS = 'https://atlas.example.com';
const NEW_ADDRESS = 'https://atlas.example.org';

function itemAt(sourceUrl: string): string {
    return yaml.stringify({
        name: 'Atlas',
        slug: 'atlas',
        description: 'Maps of the world',
        source_url: sourceUrl,
        category: 'Maps',
        tags: [],
    });
}

(hasGit ? describe : describe.skip)(
    'ItemHealthService, a check whose item got another address meanwhile',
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
        let ops: GitOperations;
        let somebodyElse: GitOperations;
        /** Whether the teammate pushes the new address right before the next push. */
        let movesFirst: boolean;

        async function teammateGivesNewAddress(): Promise<void> {
            const dir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.writeFile(path.join(dir, ITEM_FILE), itemAt(NEW_ADDRESS));
            await somebodyElse.add(dir, '.');
            await somebodyElse.commit(dir, 'Give Atlas its new address', AUTHOR);
            await somebodyElse.push({ dir, token: 'token' });
        }

        function makeService(): ItemHealthService {
            const facade = new GitFacadeService(
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
            const push = facade.push.bind(facade);
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
                getPlugin: async () => ops,
                push: async (...args: Parameters<GitFacadeService['push']>) => {
                    if (movesFirst) {
                        movesFirst = false;
                        await teammateGivesNewAddress();
                    }
                    return push(...args);
                },
            });
            const aiFacade = { isConfigured: () => false };
            return new ItemHealthService(facade, aiFacade as never, {} as never);
        }

        function commitsOnMain(): string[] {
            return runGit(['log', '--format=%s', 'main'], remotes.dir(DATA)).split('\n');
        }

        async function localItem() {
            const dir = await ops.cloneOrPull({ ...DATA, token: 'token' });
            const data = await DataRepository.create(dir);
            return { dir, item: await data.getItem('atlas') };
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-item-health-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', { [ITEM_FILE]: itemAt(OLD_ADDRESS) });
            movesFirst = false;
            checkLinksMock.mockReset();
            checkLinksMock.mockImplementation(async (urls: string[]) =>
                Object.fromEntries(urls.map((url) => [url, { status: 'alive', statusCode: 200 }])),
            );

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

        it('saves nothing when the address changed while the link was checked', async () => {
            checkLinksMock.mockImplementation(async (urls: string[]) => {
                await teammateGivesNewAddress();
                return Object.fromEntries(
                    urls.map((url) => [url, { status: 'alive', statusCode: 200 }]),
                );
            });

            const result = await makeService().runScheduledCheck(work as never, user as never);

            expect(result.items).toEqual([
                expect.objectContaining({ slug: 'atlas', source_url: NEW_ADDRESS }),
            ]);
            expect(commitsOnMain()[0]).toBe('Give Atlas its new address');
            expect(commitsOnMain()).toHaveLength(2);
        });

        it('saves nothing on the second try when the pull brought the new address', async () => {
            movesFirst = true;

            const result = await makeService().runScheduledCheck(work as never, user as never);

            expect(result.items).toEqual([
                expect.objectContaining({ slug: 'atlas', source_url: NEW_ADDRESS }),
            ]);
            expect(commitsOnMain()[0]).toBe('Give Atlas its new address');
            expect(commitsOnMain()).toHaveLength(2);
            const { dir, item } = await localItem();
            expect(item?.source_url).toBe(NEW_ADDRESS);
            expect(item?.health).toBeUndefined();
            expect(runGit(['rev-parse', 'HEAD'], dir)).toBe(remotes.tip(DATA, 'main'));
        });

        it('saves the health of an item whose address stayed', async () => {
            const result = await makeService().runScheduledCheck(work as never, user as never);

            expect(result.items[0].health?.status).toBe('healthy');
            expect(commitsOnMain()).toHaveLength(2);
            const { item } = await localItem();
            expect(item?.health?.status).toBe('healthy');
        });
    },
);
