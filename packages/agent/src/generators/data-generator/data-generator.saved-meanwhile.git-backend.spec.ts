import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import type { ItemData } from '@ever-works/contracts';
import { GitFacadeService } from '../../facades/git.facade';
import { GenerationMethod } from '../../items-generator/dto';
import { WorksConfigWriterService } from '../../works-config/services/works-config-writer.service';
import { WorksConfigService } from '../../works-config/services/works-config.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../website-generator/__tests__/website-update.git-backend.fixture';
import { DataGeneratorService } from './data-generator.service';

/**
 * A generation of a Work asks the AI for minutes. What somebody saves in the Work meanwhile, in the
 * same API process or straight in the repository, is still there after the run.
 *
 * The real `GitFacadeService`, `GitOperations` and writer of `works.yml` run against a bare
 * repository served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

type RunHooks = {
    whileAiWorks?: () => Promise<void>;
    whileIconsAreDrawn?: () => Promise<void>;
    beforeRunCommits?: () => Promise<void>;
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

function generatedItem(name: string): Partial<ItemData> {
    return {
        name,
        slug: name.toLowerCase(),
        description: `${name}, as the run describes it`,
        source_url: `https://${name.toLowerCase()}.example.com`,
        category: 'maps',
        tags: [],
        markdown: `# ${name}`,
    };
}

(hasGit ? describe : describe.skip)(
    'DataGeneratorService, somebody saves in a Work while a generation runs',
    () => {
        const work = {
            id: 'work-1',
            slug: 'field-notes',
            name: 'Field Notes',
            description: 'Notes from the field',
            kind: 'directory',
            user: { id: 'owner-1' },
            gitProvider: 'github',
            organization: null,
            getDataRepo: () => DATA.repo,
            getMainRepo: () => 'field-notes',
            getWebsiteRepo: () => 'field-notes-website',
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

        function makeService(hooks: RunHooks = {}): DataGeneratorService {
            const facade = new GitFacadeService(
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
            const commit = facade.commit.bind(facade);
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
                getPlugin: async () => ops,
                repositoryExists: async () => true,
                getRepository: async () => null,
                getWebUrl: async () => 'https://git.example.com/acme/field-notes',
                createRepository: async () => ({
                    owner: DATA.owner,
                    name: DATA.repo,
                    fullName: `${DATA.owner}/${DATA.repo}`,
                }),
                commit: async (...args: Parameters<GitFacadeService['commit']>) => {
                    await hooks.beforeRunCommits?.();
                    return commit(...args);
                },
            });
            const pipeline = {
                execute: async () => {
                    await hooks.whileAiWorks?.();
                    return {
                        success: true,
                        outputs: {
                            items: ['Atlas', 'Globe', 'Sextant'].map(generatedItem),
                            categories: [
                                { id: 'maps', name: 'Maps' },
                                { id: 'instruments', name: 'Instruments' },
                            ],
                            tags: [{ id: 'paper', name: 'Paper' }],
                            collections: [],
                            brands: [],
                        },
                        duration: 1,
                        stepsCompleted: 1,
                        totalSteps: 1,
                    };
                },
            };
            const icons = {
                enrichCategories: async (categories: unknown[]) => {
                    await hooks.whileIconsAreDrawn?.();
                    return categories;
                },
                enrichCollections: async (collections: unknown[]) => collections,
            };
            return new DataGeneratorService(
                facade,
                pipeline as never,
                { updateWork: jest.fn(), updateLastPullRequest: jest.fn() } as never,
                new WorksConfigWriterService(new WorksConfigService(facade)),
                icons as never,
            );
        }

        function generate(hooks: RunHooks, generationMethod: GenerationMethod) {
            return makeService(hooks).initialize(
                work as never,
                user as never,
                {
                    name: '',
                    prompt: 'Maps and instruments',
                    generation_method: generationMethod,
                    update_with_pull_request: false,
                } as never,
            );
        }

        /** Somebody edits the repository itself; a file with no text is deleted. */
        async function pushElsewhere(files: Record<string, string | null>): Promise<void> {
            const dir = await somebodyElse.cloneOrPull({ ...DATA, token: 'token' });
            for (const [file, text] of Object.entries(files)) {
                const target = path.join(dir, file);
                if (text === null) {
                    await fs.promises.rm(target);
                    continue;
                }
                await fs.promises.mkdir(path.dirname(target), { recursive: true });
                await fs.promises.writeFile(target, text);
            }
            runGit(['add', '--all'], dir);
            await somebodyElse.commit(dir, 'Edit the Work', AUTHOR);
            await somebodyElse.push({ dir, token: 'token' });
        }

        /** A file of the repository as its `main` holds it. */
        function published(file: string): string {
            return runGit(['show', `main:${file}`], remotes.dir(DATA));
        }

        function publishedItems(): string[] {
            const folders = runGit(['ls-tree', '--name-only', 'main:data'], remotes.dir(DATA));
            return folders.trim().split('\n');
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-data-saved-meanwhile-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', {
                '.works/works.yml': 'name: Field Notes\nkind: directory\nversion: 0.1.0\n',
                'categories.yml': '- id: maps\n  name: Maps\n',
                'tags.yml': '[]\n',
                'collections.yml': '[]\n',
                'data/atlas/atlas.yml': 'name: Atlas\ndescription: An atlas\n',
                'data/globe/globe.yml': 'name: Globe\ndescription: A globe\n',
                'data/ruler/ruler.yml': 'name: Ruler\ndescription: A ruler\n',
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
            jest.restoreAllMocks();
            await new Promise((resolve) => server.close(resolve));
            await fs.promises.rm(root, { recursive: true, force: true });
        });

        it('keeps the categories somebody saves while the AI works, next to those of the run', async () => {
            const whileAiWorks = () =>
                makeService().saveCategories(work as never, user as never, [
                    { id: 'maps', name: 'Sea maps' },
                    { id: 'coasts', name: 'Coasts' },
                ]);

            const result = await generate({ whileAiWorks }, GenerationMethod.CREATE_UPDATE);

            expect(result).toMatchObject({ success: true });
            const categories = published('categories.yml');
            expect(categories).toContain('name: Sea maps');
            expect(categories).toContain('name: Coasts');
            expect(categories).toContain('name: Instruments');
        });

        it('leaves the items somebody adds, edits and deletes while the AI works as they left them', async () => {
            const whileAiWorks = () =>
                pushElsewhere({
                    'data/atlas/atlas.yml': 'name: Atlas\ndescription: Edited by Paula\n',
                    'data/compass/compass.yml': 'name: Compass\ndescription: Added by Paula\n',
                    'data/globe/globe.yml': null,
                });

            const result = await generate({ whileAiWorks }, GenerationMethod.CREATE_UPDATE);

            expect(result).toMatchObject({
                success: true,
                stats: { newItemsCount: 1, updatedItemsCount: 0 },
            });
            expect(publishedItems()).toEqual(['atlas', 'compass', 'ruler', 'sextant']);
            expect(published('data/atlas/atlas.yml')).toContain('Edited by Paula');
        });

        it('keeps a setting somebody changes while the AI works', async () => {
            const whileAiWorks = () =>
                pushElsewhere({
                    '.works/works.yml':
                        'name: Coast Notes\nkind: directory\nversion: 0.1.0\ncompany_name: Acme\n',
                });

            await generate({ whileAiWorks }, GenerationMethod.CREATE_UPDATE);

            const settings = published('.works/works.yml');
            expect(settings).toContain('name: Coast Notes');
            expect(settings).toContain('company_name: Acme');
            expect(settings).toContain('initial_prompt: Maps and instruments');
        });

        it('clears a Work it recreates, except for what somebody saves while the AI works', async () => {
            const whileAiWorks = async () => {
                await pushElsewhere({
                    'data/atlas/atlas.yml': 'name: Atlas\ndescription: Edited by Paula\n',
                    'data/compass/compass.yml': 'name: Compass\ndescription: Added by Paula\n',
                    'categories.yml': '- id: maps\n  name: Maps\n- id: coasts\n  name: Coasts\n',
                });
            };

            const result = await generate({ whileAiWorks }, GenerationMethod.RECREATE);

            expect(result).toMatchObject({ success: true });
            expect(publishedItems()).toEqual(['atlas', 'compass', 'globe', 'sextant']);
            expect(published('data/atlas/atlas.yml')).toContain('Edited by Paula');
            expect(published('data/globe/globe.yml')).toContain('as the run describes it');
            expect(published('categories.yml')).toContain('name: Coasts');
        });

        it('lets somebody save a tag while the icons of the categories are drawn', async () => {
            const whileIconsAreDrawn = () =>
                makeService().saveTags(work as never, user as never, [
                    { id: 'brass', name: 'Brass' },
                ]);

            await generate({ whileIconsAreDrawn }, GenerationMethod.CREATE_UPDATE);

            const tags = published('tags.yml');
            expect(tags).toContain('name: Brass');
            expect(tags).toContain('name: Paper');
        });

        it('has a save that starts while the run writes wait until the run is pushed', async () => {
            const runWrites = gate();
            const saveEnded = gate();
            const steps: string[] = [];
            const beforeRunCommits = async () => {
                runWrites.open();
                // A save that does not wait has the time to run to its end here.
                await Promise.race([saveEnded.passed, delay(3000)]);
                steps.push('run commits');
            };

            const run = generate({ beforeRunCommits }, GenerationMethod.CREATE_UPDATE);
            await runWrites.passed;
            const save = makeService({
                beforeRunCommits: async () => {
                    steps.push('save commits');
                },
            }).saveTags(work as never, user as never, [{ id: 'brass', name: 'Brass' }]);
            void save.then(saveEnded.open, saveEnded.open);
            const [result] = await Promise.all([run, save]);

            expect(result).toMatchObject({ success: true });
            expect(steps).toEqual(['run commits', 'run commits', 'save commits']);
            expect(published('tags.yml')).toContain('name: Brass');
            expect(publishedItems()).toContain('sextant');
        });
    },
);
