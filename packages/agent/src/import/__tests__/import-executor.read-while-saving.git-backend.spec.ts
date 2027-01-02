jest.mock('@src/generators/markdown-generator/markdown-generator.service', () => ({
    MarkdownGeneratorService: class MarkdownGeneratorService {},
}));
jest.mock('@src/generators/website-generator/website-generator.service', () => ({
    WebsiteGeneratorService: class WebsiteGeneratorService {},
}));

import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { DataGeneratorService } from '../../generators/data-generator/data-generator.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { WorksConfigWriterService } from '../../works-config/services/works-config-writer.service';
import { WorksConfigService } from '../../works-config/services/works-config.service';
import { ImportExecutorService } from '../import-executor.service';

/**
 * Paula saves a category in Field Notes while Marie imports Field Notes into a new Work. The import
 * pulls the copy the save writes in, and a pull that fails there removes the folder.
 *
 * The real import, data generator, `GitFacadeService` and `GitOperations` run against bare
 * repositories served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const SOURCE = { owner: 'acme', repo: 'field-notes-data' };
const TARGET = { owner: 'acme', repo: 'atlases-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };
/** Longer than an import needs to read its source when it waits for nobody. */
const SOURCE_WOULD_BE_READ_MS = 3_000;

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

function workOf(id: string, name: string, repository: typeof SOURCE) {
    return {
        id,
        name,
        slug: repository.repo.replace('-data', ''),
        description: name,
        kind: 'directory',
        user: { id: 'owner-1' },
        gitProvider: 'github',
        organization: null,
        getDataRepo: () => repository.repo,
        getMainRepo: () => repository.repo.replace('-data', ''),
        getWebsiteRepo: () => repository.repo.replace('-data', '-website'),
        getRepoOwner: () => repository.owner,
        resolveCommitter: () => AUTHOR,
    } as never;
}

(hasGit ? describe : describe.skip)('an import from a Work somebody is saving in', () => {
    const user = { id: 'user-1' } as never;
    const fieldNotes = workOf('work-1', 'Field Notes', SOURCE);
    const atlases = workOf('work-2', 'Atlases', TARGET);

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let ops: GitOperations;
    let somebodyElse: GitOperations;

    function makeFacade(beforeCommit?: () => Promise<void>): GitFacadeService {
        const none = {} as never;
        const facade = new GitFacadeService(none, none, none, none, none);
        const commit = facade.commit.bind(facade);
        return Object.assign(facade, {
            resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
            getPlugin: async () => ops,
            getWebUrl: async () => 'https://git.example.com/acme/field-notes-data',
            createRepository: async () => {
                await remotes.create(TARGET);
                return { ...TARGET, name: TARGET.repo, fullName: `${TARGET.owner}/${TARGET.repo}` };
            },
            commit: async (...args: Parameters<GitFacadeService['commit']>) => {
                await beforeCommit?.();
                return commit(...args);
            },
        });
    }

    function makeGenerator(facade: GitFacadeService): DataGeneratorService {
        const writer = new WorksConfigWriterService(new WorksConfigService(facade));
        const operations = { updateWork: jest.fn(), update: jest.fn() } as never;
        return new DataGeneratorService(facade, {} as never, operations, writer, {} as never);
    }

    function importFieldNotes() {
        const facade = makeFacade();
        const nextStep = { initialize: async () => undefined } as never;
        const executor = new ImportExecutorService(
            facade,
            makeGenerator(facade),
            nextStep,
            nextStep,
            {} as never,
            {} as never,
        );
        return executor.importFromDataRepo({
            work: atlases,
            user,
            source: SOURCE,
            token: 'token',
        });
    }

    async function pushElsewhere(file: string, text: string): Promise<void> {
        const dir = await somebodyElse.cloneOrPull({ ...SOURCE, token: 'token' });
        await fs.promises.writeFile(path.join(dir, file), text);
        runGit(['add', '--all'], dir);
        await somebodyElse.commit(dir, 'Edit the Work', AUTHOR);
        await somebodyElse.push({ dir, token: 'token' });
    }

    beforeEach(async () => {
        root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-import-read-saving-'));
        remotes = new BareRemotes(root);
        await remotes.create(SOURCE);
        remotes.commitFiles(SOURCE, 'main', {
            '.works/works.yml': 'name: Field Notes\nkind: directory\nversion: 0.1.0\n',
            'categories.yml': '- id: maps\n  name: Maps\n',
            'tags.yml': '[]\n',
            'collections.yml': '[]\n',
            'data/atlas/atlas.yml': 'name: Atlas\ndescription: An atlas\ncategory: maps\n',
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

    it('keeps the category Paula saves, and brings it into the new Work', async () => {
        const written = gate();
        const mayCommit = gate();
        const paula = makeGenerator(
            makeFacade(async () => {
                written.open();
                await mayCommit.passed;
            }),
        );
        const saving = paula.changeCategories(fieldNotes, user, (entries) => ({
            entries: [...entries, { id: 'paths', name: 'Paths' }],
            result: 'saved',
        }));
        await written.passed;
        await pushElsewhere(
            'categories.yml',
            '- id: maps\n  name: Maps\n- id: coasts\n  name: Coasts\n',
        );

        const importing = importFieldNotes();
        await Promise.race([importing, delay(SOURCE_WOULD_BE_READ_MS)]);
        mayCommit.open();
        await Promise.allSettled([saving]);
        const imported = await importing;

        const saved = runGit(['show', 'main:categories.yml'], remotes.dir(SOURCE));
        expect(saved).toContain('name: Paths');
        expect(saved).toContain('name: Coasts');
        await expect(saving).resolves.toBe('saved');
        expect(imported).toMatchObject({ success: true, itemsImported: 1 });
        const copied = runGit(['show', 'main:categories.yml'], remotes.dir(TARGET));
        expect(copied).toContain('name: Paths');
        expect(copied).toContain('name: Coasts');
    });
});
