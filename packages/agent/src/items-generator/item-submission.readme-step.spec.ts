// `github-slugger` is ESM-only and the README builder imports it. Stub it so the CommonJS Jest
// runtime can load the chain.
jest.mock('github-slugger', () => {
    return class MockGithubSlugger {
        slug(input: string): string {
            return input.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        }
    };
});

import * as fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../facades/git.facade';
import { MarkdownGeneratorService } from '../generators/markdown-generator/markdown-generator.service';
import {
    BareRemotes,
    type Coordinates,
    hasGit,
    runGit,
    serveGitHttpBackend,
} from '../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { GenerationMethod } from './dto';
import { ItemSubmissionService } from './item-submission.service';

/**
 * An item sent or removed as a pull request, then the README step that follows it in the API: that
 * step switches the shared copy of the data repository to the change's branch and writes the README
 * there. The change's branch has to be in that copy for the README to show it.
 *
 * The real `GitFacadeService`, `GitOperations` and `MarkdownGeneratorService` run against bare
 * repositories served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const WEBSITE = { owner: 'acme', repo: 'field-notes' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };
/** The item file of `name` in the data repository. */
function itemFile(name: string): string {
    const slug = name.toLowerCase();
    return `name: ${name}\nsource_url: https://example.com/${slug}\ndescription: About ${name}\ncategory: notes\n`;
}

/** A data repository with one item, Globe. */
const BASE_FILES = {
    'config.yml': 'site: field notes\n',
    'markdown/header.md': '# Field notes\n',
    'markdown/footer.md': 'The end\n',
    'categories.yml': '- id: notes\n  name: notes\n',
    'tags.yml': '[]\n',
    'data/globe/globe.yml': itemFile('Globe'),
};

const README_REPOSITORIES = [
    ['a repository of its own', WEBSITE],
    ['the data repository', DATA],
] as const;

type PullRequestResult = { pr_branch_name?: string; pr_title?: string; pr_body?: string };

(hasGit ? describe : describe.skip)(
    'ItemSubmissionService, an item sent or removed as a pull request and the README step after it',
    () => {
        let root: string;
        let server: Server;
        let remotes: BareRemotes;
        let facade: GitFacadeService;

        /** A Work whose README goes to `readmeRepository`. */
        function workWithReadmeIn(readmeRepository: Coordinates) {
            return {
                id: 'work-1',
                slug: 'field-notes',
                name: 'Field notes',
                description: 'Notes from the field',
                kind: 'work',
                organization: false,
                user: { id: 'owner-1' },
                gitProvider: 'github',
                getDataRepo: () => DATA.repo,
                getMainRepo: () => readmeRepository.repo,
                getRepoOwner: () => DATA.owner,
                resolveCommitter: () => AUTHOR,
            };
        }

        /** The README of each branch of `repository` but `main`. */
        function readmesOfOtherBranches(repository: Coordinates): string[] {
            return remotes
                .branches(repository)
                .filter((branch) => branch !== 'main')
                .map((branch) => runGit(['show', `${branch}:README.md`], remotes.dir(repository)));
        }

        beforeEach(async () => {
            root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ew-item-readme-step-'));
            remotes = new BareRemotes(root);
            await remotes.create(DATA);
            remotes.commitFiles(DATA, 'main', BASE_FILES);

            server = await serveGitHttpBackend(remotes.gitRoot);
            const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            const ops = new GitOperations(
                () => ({ username: 'x-access-token', password: 'token' }),
                (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
                { baseDir: path.join(root, 'api') },
            );
            facade = new GitFacadeService(
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: ops, token: 'token' }),
                getPlugin: async () => ops,
                createRepository: async ({ name }: { name: string }) => ({
                    owner: DATA.owner,
                    name,
                    created: false,
                    url: `${baseUrl}/${DATA.owner}/${name}`,
                }),
                createPullRequest: async () => ({ number: 1, url: `${baseUrl}/pull/1` }),
            });
        });

        afterEach(async () => {
            jest.restoreAllMocks();
            await new Promise((resolve) => server.close(resolve));
            await fs.promises.rm(root, { recursive: true, force: true });
        });

        /** The submission service and the README step of the API, with their logs quiet. */
        function apiServices() {
            const submission = new ItemSubmissionService(facade, {
                isAvailable: () => false,
                capture: jest.fn(),
            } as never);
            const readme = new MarkdownGeneratorService(facade, {
                updateWork: async () => undefined,
                updateLastPullRequest: async () => undefined,
            } as never);
            for (const service of [submission, readme]) {
                for (const level of ['error', 'warn', 'log', 'debug'] as const) {
                    jest.spyOn((service as any).logger, level).mockImplementation(() => undefined);
                }
            }
            return { submission, readme };
        }

        /** The README step the API runs after a change sent as the pull request of `result`. */
        function readmeStepAfter(
            readme: MarkdownGeneratorService,
            work: ReturnType<typeof workWithReadmeIn>,
            result: PullRequestResult,
        ) {
            return readme.initialize(work as never, { id: 'user-1' } as never, {
                generation_method: GenerationMethod.CREATE_UPDATE,
                pr_update: {
                    branch: result.pr_branch_name,
                    title: result.pr_title,
                    body: result.pr_body,
                },
            });
        }

        async function createWebsiteRepository(readmeRepository: Coordinates): Promise<void> {
            if (readmeRepository !== WEBSITE) {
                return;
            }
            await remotes.create(WEBSITE);
            remotes.commitFiles(WEBSITE, 'main', { 'README.md': 'Field notes\n' });
        }

        it.each(README_REPOSITORIES)(
            'shows the item in the README of its pull request, with the README in %s',
            async (_where, readmeRepository) => {
                await createWebsiteRepository(readmeRepository);
                const work = workWithReadmeIn(readmeRepository);
                const { submission, readme } = apiServices();

                const result = await submission.submitItem(
                    work as never,
                    { id: 'user-1' } as never,
                    {
                        name: 'Atlas',
                        description: 'About Atlas',
                        source_url: 'https://example.com/atlas',
                        category: 'notes',
                        create_pull_request: true,
                    } as never,
                );
                await readmeStepAfter(readme, work, result);

                expect(result.status).toBe('success');
                const readmes = readmesOfOtherBranches(readmeRepository);
                expect(readmes).toHaveLength(1);
                expect(readmes[0]).toContain('Atlas');
            },
        );

        it.each(README_REPOSITORIES)(
            'leaves a removed item out of the README of its pull request, with the README in %s',
            async (_where, readmeRepository) => {
                const files = { ...BASE_FILES, 'data/atlas/atlas.yml': itemFile('Atlas') };
                remotes.commitFiles(DATA, 'main', files);
                await createWebsiteRepository(readmeRepository);
                const work = workWithReadmeIn(readmeRepository);
                const { submission, readme } = apiServices();

                const result = await submission.removeItem(
                    work as never,
                    { id: 'user-1' } as never,
                    { item_slug: 'atlas', create_pull_request: true } as never,
                );
                await readmeStepAfter(readme, work, result);

                expect(result.status).toBe('success');
                const readmes = readmesOfOtherBranches(readmeRepository);
                expect(readmes).toHaveLength(1);
                expect(readmes[0]).toContain('Globe');
                expect(readmes[0]).not.toContain('Atlas');
            },
        );
    },
);
