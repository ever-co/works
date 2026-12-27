import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@nestjs/common';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../facades/git.facade';
import { DataGeneratorService } from '../generators/data-generator/data-generator.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { AccountImportService } from './account-import.service';
import type { AccountExportPayload, ExportedWork, ImportResult } from './types';

const OWNER = 'marie';
const AUTHOR = { name: 'Marie', email: 'marie@example.com' };

/** Called before a step of the git layer, a commit with its folder and its message. */
type GitStepHooks = {
    beforeCommit?: (dir: string, message: string) => Promise<void>;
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

function isImport(message: string): boolean {
    return message.startsWith('import:');
}

/** One of Marie's Works, as the import and the saves of the Work read it. */
function makeWork(slug: string) {
    return {
        id: `work-${slug}`,
        slug,
        name: slug,
        kind: 'directory',
        userId: 'user-1',
        user: { id: 'user-1' },
        owner: OWNER,
        gitProvider: 'github',
        getRepoOwner: () => OWNER,
        getDataRepo: () => `${slug}-data`,
        resolveCommitter: () => AUTHOR,
    };
}

/** The entry of the Work `slug` in Marie's backup, with one item. */
function exportedWork(slug: string, itemSlug: string): ExportedWork {
    return {
        name: slug,
        slug,
        owner: OWNER,
        gitProvider: 'github',
        items: [
            {
                name: itemSlug,
                slug: itemSlug,
                description: `About ${itemSlug}`,
                source_url: `https://example.com/${itemSlug}`,
                category: 'maps',
                tags: [],
                markdown: `# ${itemSlug}\n`,
            },
        ],
    } as unknown as ExportedWork;
}

/**
 * Marie imports her backup with "Overwrite" while a category of the same Work is saved. Both go
 * through the one copy of the Work's data repository this process has.
 *
 * The real `GitFacadeService` and `GitOperations` run against bare repositories served by
 * `git http-backend`. Skipped without `git`.
 */
(hasGit ? describe : describe.skip)('An account import and a save of the same Work', () => {
    const atlases = makeWork('atlases');
    const recipes = makeWork('recipes');
    const works = [atlases, recipes];
    const atlasesData = { owner: OWNER, repo: 'atlases-data' };
    const recipesData = { owner: OWNER, repo: 'recipes-data' };

    let root: string;
    let remotes: BareRemotes;
    let server: Server;
    let facade: GitFacadeService;
    let hooks: GitStepHooks;

    jest.setTimeout(60_000);

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-import-shared-copy-'));
        remotes = new BareRemotes(root);
        for (const repository of [atlasesData, recipesData]) {
            await remotes.create(repository);
            remotes.commitFiles(repository, 'main', {
                'README.md': 'data\n',
                'categories.yml': '- id: maps\n  name: Maps\n',
            });
        }
        server = await serveGitHttpBackend(remotes.gitRoot);
        hooks = {};
        facade = makeFacade(makeOperations('api'));
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    /** The git layer of one process: its copies lie in a folder of its own. */
    function makeOperations(processName: string): GitOperations {
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        return new GitOperations(
            () => ({ username: 'x-access-token', password: 'token' }),
            (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
            { baseDir: path.join(root, processName) },
        );
    }

    function makeFacade(operations: GitOperations): GitFacadeService {
        const unused = {} as never;
        const made = new GitFacadeService(unused, unused, unused, unused, unused);
        const commit = made.commit.bind(made);
        const push = made.push.bind(made);
        Object.assign(made, {
            resolvePluginAndToken: async () => ({ plugin: operations, token: 'token' }),
            getPlugin: async () => operations,
            commit: async (...args: Parameters<GitFacadeService['commit']>) => {
                const [, dir, message] = args;
                await hooks.beforeCommit?.(dir, message);
                return commit(...args);
            },
            push: async (...args: Parameters<GitFacadeService['push']>) => {
                await hooks.beforePush?.();
                return push(...args);
            },
        });
        return made;
    }

    function silence(service: unknown): void {
        const { logger } = service as { logger: Logger };
        jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
    }

    /** Import `exported` over the Works Marie has, as "Overwrite" does for each of them. */
    async function importOver(...exported: ExportedWork[]): Promise<ImportResult> {
        const unused = {} as never;
        const queryRunner = {
            connect: jest.fn(),
            startTransaction: jest.fn(),
            commitTransaction: jest.fn(),
            rollbackTransaction: jest.fn(),
            release: jest.fn(),
        };
        const workRepository = {
            findByOwnerAndSlug: jest.fn(async ({ slug }: { slug: string }) =>
                works.find((work) => work.slug === slug),
            ),
            findImportedFromOwner: jest.fn().mockResolvedValue(null),
            update: jest.fn(),
        };
        const userRepository = {
            findById: jest.fn().mockResolvedValue({ id: 'user-1', username: OWNER, ...AUTHOR }),
        };
        const importer = new AccountImportService(
            { createQueryRunner: () => queryRunner } as never,
            workRepository as never,
            unused,
            unused,
            unused,
            unused,
            unused,
            userRepository as never,
            unused,
            unused,
            facade,
            unused,
        );
        silence(importer);
        const payload = {
            version: 1,
            exportedAt: '2026-12-27T00:00:00.000Z',
            includesSecrets: false,
            data: { works: exported, userPlugins: [] },
        } as unknown as AccountExportPayload;
        return importer.applyImport(
            'user-1',
            payload,
            exported.map(({ slug }) => ({ slug, strategy: 'overwrite' as const })),
        );
    }

    /** Add a category to the Work, as its Categories page does. */
    async function addCategory(work: typeof atlases, id: string): Promise<void> {
        const unused = {} as never;
        const saves = new DataGeneratorService(facade, unused, unused, unused, unused);
        silence(saves);
        await saves.changeCategories(work as never, work.user as never, (categories) => ({
            entries: [...categories, { id, name: id }],
            result: undefined,
        }));
    }

    /** Another process, with a copy of its own, pushes a file to the data repository. */
    async function pushFromElsewhere(
        repository: typeof atlasesData,
        file: string,
        content: string,
    ): Promise<void> {
        const elsewhere = makeOperations('worker');
        const dir = await elsewhere.cloneOrPull({ ...repository, token: 'token' });
        await fs.writeFile(path.join(dir, file), content);
        await elsewhere.add(dir, file);
        await elsewhere.commit(dir, `write ${file}`, AUTHOR);
        await elsewhere.push({ dir, token: 'token' });
    }

    /** A file of the data repository as its `main` holds it. */
    function published(repository: typeof atlasesData, file: string): string {
        return runGit(['show', `main:${file}`], remotes.dir(repository));
    }

    /** The files each commit on `main` carries, by the title of the commit. */
    function filesByCommit(repository: typeof atlasesData): Record<string, string[]> {
        const log = runGit(
            ['log', '--format=commit %s', '--name-only', 'main'],
            remotes.dir(repository),
        );
        const files: Record<string, string[]> = {};
        let title = '';
        for (const line of log.split('\n')) {
            if (line.startsWith('commit ')) {
                title = line.slice('commit '.length);
                files[title] = [];
            } else if (line !== '') {
                files[title].push(line);
            }
        }
        return files;
    }

    const EACH_WITH_ITS_OWN_FILES = {
        'import: restore 1 items from account export': [
            'data/atlas/atlas.md',
            'data/atlas/atlas.yml',
        ],
        'update categories': ['categories.yml'],
    };

    it('keeps both when the category is saved while the import is writing', async () => {
        const importHasWritten = gate();
        hooks.beforeCommit = async (_dir, message) => {
            if (isImport(message)) {
                importHasWritten.open();
                await delay(500);
            }
        };

        const imported = importOver(exportedWork('atlases', 'atlas'));
        await importHasWritten.passed;
        const saved = addCategory(atlases, 'coasts');
        const [result] = await Promise.all([imported, saved]);

        expect(result.warnings).toEqual([]);
        expect(result.worksUpdated).toBe(1);
        expect(published(atlasesData, 'data/atlas/atlas.yml')).toContain('name: atlas');
        expect(published(atlasesData, 'categories.yml')).toContain('coasts');
        expect(published(atlasesData, 'categories.yml')).toContain('Maps');
        expect(filesByCommit(atlasesData)).toEqual(
            expect.objectContaining(EACH_WITH_ITS_OWN_FILES),
        );
    });

    it('keeps both when the import starts while the category is being saved', async () => {
        const categoryIsWritten = gate();
        hooks.beforeCommit = async (_dir, message) => {
            if (!isImport(message)) {
                categoryIsWritten.open();
                await delay(500);
            }
        };

        const saved = addCategory(atlases, 'coasts');
        await categoryIsWritten.passed;
        const imported = importOver(exportedWork('atlases', 'atlas'));
        const [result] = await Promise.all([imported, saved]);

        expect(result.warnings).toEqual([]);
        expect(published(atlasesData, 'data/atlas/atlas.yml')).toContain('name: atlas');
        expect(published(atlasesData, 'categories.yml')).toContain('coasts');
        expect(filesByCommit(atlasesData)).toEqual(
            expect.objectContaining(EACH_WITH_ITS_OWN_FILES),
        );
    });

    it('holds up no Work of the file but the one it is writing', async () => {
        const recipesAreWritten = gate();
        const mayGoOn = gate();
        hooks.beforeCommit = async (dir, message) => {
            const isImportOfRecipes = isImport(message) && dir.includes('recipes');
            if (isImportOfRecipes) {
                recipesAreWritten.open();
                await mayGoOn.passed;
            }
        };

        const imported = importOver(
            exportedWork('atlases', 'atlas'),
            exportedWork('recipes', 'soup'),
        );
        await recipesAreWritten.passed;
        await addCategory(atlases, 'coasts');
        mayGoOn.open();
        const result = await imported;

        expect(result.warnings).toEqual([]);
        expect(result.worksUpdated).toBe(2);
        expect(published(atlasesData, 'categories.yml')).toContain('coasts');
        expect(published(recipesData, 'data/soup/soup.yml')).toContain('name: soup');
    });

    it('writes the content again on top of what another process pushed first', async () => {
        let isFirstPush = true;
        hooks.beforePush = async () => {
            if (isFirstPush) {
                isFirstPush = false;
                await pushFromElsewhere(atlasesData, 'categories.yml', '- id: coasts\n');
            }
        };
        const exported = exportedWork('atlases', 'atlas');
        exported.items?.push({ ...exported.items[0], slug: '../elsewhere' });

        const result = await importOver(exported);

        expect(result.worksWithoutContent).toBeUndefined();
        expect(result.warnings).toEqual([
            'Skipped item with invalid slug "../elsewhere" in work "atlases"',
        ]);
        expect(published(atlasesData, 'data/atlas/atlas.yml')).toContain('name: atlas');
        expect(published(atlasesData, 'categories.yml')).toContain('coasts');
    });

    it('leaves content it could not push out of the next save, and brings it with the next import', async () => {
        hooks.beforePush = async () => {
            throw new Error('HTTP Error: 403 Forbidden');
        };
        const failed = await importOver(exportedWork('atlases', 'atlas'));
        hooks = {};
        await addCategory(atlases, 'coasts');
        const publishedBySave = filesByCommit(atlasesData);
        const result = await importOver(exportedWork('atlases', 'atlas'));

        expect(failed.worksWithoutContent).toEqual(['atlases']);
        expect(Object.keys(publishedBySave)).not.toContain(
            'import: restore 1 items from account export',
        );
        expect(publishedBySave['update categories']).toEqual(['categories.yml']);
        expect(result.warnings).toEqual([]);
        expect(filesByCommit(atlasesData)).toEqual(
            expect.objectContaining(EACH_WITH_ITS_OWN_FILES),
        );
    });

    it('leaves what another writer has not committed yet out of its own commit', async () => {
        const dir = await makeOperations('api').cloneOrPull({ ...atlasesData, token: 'token' });
        await fs.writeFile(path.join(dir, 'tags.yml'), '- id: half-done\n');

        const result = await importOver(exportedWork('atlases', 'atlas'));

        expect(result.warnings).toEqual([]);
        expect(filesByCommit(atlasesData)['import: restore 1 items from account export']).toEqual([
            'data/atlas/atlas.md',
            'data/atlas/atlas.yml',
        ]);
        expect(await fs.readFile(path.join(dir, 'tags.yml'), 'utf8')).toBe('- id: half-done\n');
    });
});
