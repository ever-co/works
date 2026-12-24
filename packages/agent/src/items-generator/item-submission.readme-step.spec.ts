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
 * An item sent as a pull request, then the README step that follows it in the API: that step
 * switches the shared copy of the data repository to the item's branch and writes the README there.
 * The item's branch has to be in that copy for the README to show the item.
 *
 * The real `GitFacadeService`, `GitOperations` and `MarkdownGeneratorService` run against bare
 * repositories served by `git http-backend`. Skipped without `git`.
 */

jest.setTimeout(120_000);

const DATA = { owner: 'acme', repo: 'field-notes-data' };
const WEBSITE = { owner: 'acme', repo: 'field-notes' };
const AUTHOR = { name: 'Paula', email: 'paula@example.com' };

(hasGit ? describe : describe.skip)(
    'ItemSubmissionService, an item sent as a pull request and the README step after it',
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
            remotes.commitFiles(DATA, 'main', {
                'config.yml': 'site: field notes\n',
                'markdown/header.md': '# Field notes\n',
                'markdown/footer.md': 'The end\n',
                'categories.yml': '- id: notes\n  name: notes\n',
                'tags.yml': '[]\n',
                'data/globe/globe.yml':
                    'name: Globe\nsource_url: https://example.com/globe\ndescription: About Globe\ncategory: notes\n',
            });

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

        it.each([
            ['a repository of its own', WEBSITE],
            ['the data repository', DATA],
        ])(
            'shows the item in the README of its pull request, with the README in %s',
            async (_where, readmeRepository) => {
                if (readmeRepository === WEBSITE) {
                    await remotes.create(WEBSITE);
                    remotes.commitFiles(WEBSITE, 'main', { 'README.md': 'Field notes\n' });
                }
                const work = workWithReadmeIn(readmeRepository);
                const user = { id: 'user-1' };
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
                        jest.spyOn((service as any).logger, level).mockImplementation(
                            () => undefined,
                        );
                    }
                }

                const result = await submission.submitItem(
                    work as never,
                    user as never,
                    {
                        name: 'Atlas',
                        description: 'About Atlas',
                        source_url: 'https://example.com/atlas',
                        category: 'notes',
                        create_pull_request: true,
                    } as never,
                );
                await readme.initialize(work as never, user as never, {
                    generation_method: GenerationMethod.CREATE_UPDATE,
                    pr_update: {
                        branch: result.pr_branch_name,
                        title: result.pr_title,
                        body: result.pr_body,
                    },
                });

                expect(result.status).toBe('success');
                const readmes = readmesOfOtherBranches(readmeRepository);
                expect(readmes).toHaveLength(1);
                expect(readmes[0]).toContain('Atlas');
            },
        );
    },
);
