import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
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
 * Paula saves a category while Marie opens the same Work. The page pulls the copy the save writes
 * in, and a pull that fails there removes the folder: the save has to be out of it first.
 *
 * The real `GitFacadeService` and `GitOperations` run against a bare repository served by
 * `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };
/** Longer than a page needs to pull and read when it waits for nobody. */
const PAGE_WOULD_BE_DONE_MS = 3_000;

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
    'DataGeneratorService, somebody opens a Work while a save is half written',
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

        function makeService(beforeCommit?: () => Promise<void>): DataGeneratorService {
            const none = {} as never;
            const facade = new GitFacadeService(none, none, none, none, none);
            const commit = facade.commit.bind(facade);
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
                getPlugin: async () => ops,
                commit: async (...args: Parameters<GitFacadeService['commit']>) => {
                    await beforeCommit?.();
                    return commit(...args);
                },
            });
            return new DataGeneratorService(facade, none, none, none, none);
        }

        async function pushElsewhere(file: string, text: string): Promise<void> {
            const dir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            await fs.promises.writeFile(path.join(dir, file), text);
            runGit(['add', '--all'], dir);
            await somebodyElse.commit(dir, 'Edit the Work', AUTHOR);
            await somebodyElse.push({ dir, token: 'token' });
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-data-read-saving-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', {
                '.works/works.yml': 'name: Field Notes\nkind: directory\nversion: 0.1.0\n',
                'categories.yml': '- id: maps\n  name: Maps\n',
                'tags.yml': '[]\n',
                'collections.yml': '[]\n',
            });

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
            await new Promise((resolve) => server.close(resolve));
            await fs.promises.rm(root, { recursive: true, force: true });
        });

        it('keeps the category Paula saves, and shows it to Marie with the one pushed meanwhile', async () => {
            const written = gate();
            const mayCommit = gate();
            const saving = makeService(async () => {
                written.open();
                await mayCommit.passed;
            }).changeCategories(work as never, user as never, (entries) => ({
                entries: [...entries, { id: 'paths', name: 'Paths' }],
                result: 'saved',
            }));
            await written.passed;
            await pushElsewhere(
                'categories.yml',
                '- id: maps\n  name: Maps\n- id: coasts\n  name: Coasts\n',
            );

            const opening = makeService().getCategoriesTags(work as never, user as never);
            await Promise.race([opening, delay(PAGE_WOULD_BE_DONE_MS)]);
            mayCommit.open();
            await Promise.allSettled([saving]);

            const published = runGit(['show', 'main:categories.yml'], remotes.dir(DATA));
            expect(published).toContain('name: Paths');
            expect(published).toContain('name: Coasts');
            await expect(saving).resolves.toBe('saved');
            const { categories } = await opening;
            expect(categories.map(({ name }) => name).sort()).toEqual(['Coasts', 'Maps', 'Paths']);
        });
    },
);
