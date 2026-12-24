import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { WebsiteRepositoryCreationMethod } from '../../items-generator/dto/create-items-generator.dto';
import type { WorkRepository } from '../../database/repositories/work.repository';
import type { User } from '../../entities/user.entity';
import type { Work } from '../../entities/work.entity';
import type { BranchSyncService } from './branch-sync.service';
import { WebsiteGeneratorService } from './website-generator.service';
import type { WebsiteTemplateResolverService } from './website-template-resolver.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
    type Coordinates,
} from './__tests__/website-update.git-backend.fixture';

/**
 * The website create when GitHub answers a repository that already exists, against real
 * repositories.
 *
 * Mara keeps their own `mara/bakery-website` on GitHub: their files on `main` and a branch
 * `recipes`, nothing of the template. They then make a Work "Bakery", whose website name is
 * `bakery-website` too. Before, a run took that repository for the Work's website, because no
 * other Work named it, and pushed the template over it.
 *
 * The real `GitFacadeService` and `GitOperations` clone and push against bare repositories
 * served by `git http-backend`; GitHub's REST answers are read from the same bare repositories
 * with git itself. Skipped without the `git` binary.
 */

jest.setTimeout(180_000);

const TEMPLATE = { owner: 'ever-works', repo: 'directory-web-template' };
const OWNER = 'mara';
const WEBSITE = { owner: OWNER, repo: 'bakery-website' };
const WORK_ID = '7b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const UNIQUE_NAME = 'bakery-website-7b1c2d3';

const TEMPLATE_CONFIG = {
    id: 'classic',
    name: 'Classic',
    description: 'Classic template',
    ...TEMPLATE,
    branch: 'main',
    syncBranches: ['main'],
    betaBranch: 'main',
};

const user = { id: 'user-mara' } as User;

/** A Work with no website record, as every Work from before the record and a new one look. */
function bakeryWork(options: { imported: boolean }): Work {
    const work = {
        id: WORK_ID,
        name: 'Bakery',
        slug: 'bakery',
        gitProvider: 'github',
        organization: false,
        user: { id: 'user-mara' },
        websiteRepositoryFullName: null as string | null,
        websiteRepositoryId: null as string | null,
        sourceRepository: options.imported
            ? {
                  url: `https://github.com/${OWNER}/bakeries`,
                  owner: OWNER,
                  repo: 'bakeries',
                  type: 'data_repo',
                  importedAt: new Date('2026-12-01T00:00:00.000Z'),
                  relatedRepositories: { data: { owner: OWNER, repo: 'bakeries' } },
              }
            : undefined,
        getRepoOwner: () => OWNER,
        getWebsiteRepo(): string {
            const source = (this as { sourceRepository?: Work['sourceRepository'] })
                .sourceRepository;
            return source?.relatedRepositories?.website?.repo ?? WEBSITE.repo;
        },
        resolveCommitter: () => ({ name: 'Mara Lind', email: 'mara@example.com' }),
    };
    return work as unknown as Work;
}

function exists(remotes: BareRemotes, repository: Coordinates): boolean {
    return fs.existsSync(remotes.dir(repository));
}

/** Every branch of a bare repository with its tip. */
function heads(remotes: BareRemotes, repository: Coordinates): Record<string, string> {
    const names = remotes.branches(repository).filter((name) => name !== '');
    return Object.fromEntries(names.map((name) => [name, remotes.tip(repository, name)]));
}

/** `git log` of a bare repository as GitHub's REST answers it: newest first, sha and subject. */
function log(remotes: BareRemotes, repository: Coordinates, args: string[]) {
    const out = runGit(['log', '--format=%H%x1f%s', ...args], remotes.dir(repository));
    if (out === '') {
        return [];
    }
    return out.split('\n').map((line) => {
        const [sha, message] = line.split('\x1f');
        return {
            sha,
            message,
            author: { name: 'Spec', email: 'spec@example.invalid' },
            date: '2023-11-14T22:13:20Z',
        };
    });
}

function providerError(status: number, message: string): Error {
    return Object.assign(new Error(message), { status });
}

(hasGit ? describe : describe.skip)(
    'WebsiteGeneratorService, a website repository that already exists',
    () => {
        let root: string;
        let server: Server;
        let remotes: BareRemotes;
        let service: WebsiteGeneratorService;
        let facade: GitFacadeService;
        let templateMain: string;
        let maraHeads: Record<string, string>;
        let commitListFailure: Error | null;
        let warnings: string[];

        beforeEach(async () => {
            root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ew-found-website-'));
            remotes = new BareRemotes(root);
            commitListFailure = null;

            await remotes.create(TEMPLATE);
            const first = remotes.commitFiles(TEMPLATE, 'main', {
                'package.json': '{ "name": "directory-web-template" }\n',
                'app/page.tsx': 'template page\n',
            });
            templateMain = remotes.commitFiles(
                TEMPLATE,
                'main',
                {
                    'package.json': '{ "name": "directory-web-template", "version": "2.0.0" }\n',
                    'app/page.tsx': 'template page\n',
                },
                first,
            );

            await remotes.create(WEBSITE);
            const own = remotes.commitFiles(WEBSITE, 'main', {
                'package.json': '{ "name": "maras-bakery" }\n',
                'index.html': '<h1>Mara bakes</h1>\n',
            });
            remotes.commitFiles(WEBSITE, 'recipes', { 'bread.md': 'flour, water, salt\n' }, own);
            maraHeads = heads(remotes, WEBSITE);

            server = await serveGitHttpBackend(remotes.gitRoot);
            const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            const provider = new GitOperations(
                () => ({ username: 'x-access-token', password: 'token' }),
                (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
                { baseDir: path.join(root, 'work') },
            );
            facade = new GitFacadeService(
                {} as never,
                {} as never,
                {} as never,
                {} as never,
                {} as never,
            );
            Object.assign(facade, {
                resolvePluginAndToken: async () => ({ plugin: provider, token: 'token' }),
                getPlugin: async () => provider,
                // GitHub's create answers an existing repository without its id.
                createRepository: async (options: { name: string }) => {
                    const coordinates = { owner: OWNER, repo: options.name };
                    const existed = exists(remotes, coordinates);
                    if (!existed) {
                        await remotes.create(coordinates);
                    }
                    const answer = {
                        owner: OWNER,
                        name: options.name,
                        fullName: `${OWNER}/${options.name}`,
                        defaultBranch: 'main',
                        isPrivate: true,
                        url: `https://github.com/${OWNER}/${options.name}`,
                        cloneUrl: `https://github.com/${OWNER}/${options.name}.git`,
                    };
                    if (existed) {
                        return answer;
                    }
                    return { ...answer, id: '4242' };
                },
                getRepositoryIdentity: async () => null,
                updateRepository: async () => ({}),
                listBranches: async (owner: string, repo: string) =>
                    Object.entries(heads(remotes, { owner, repo })).map(([name, commit]) => ({
                        name,
                        commit,
                        isDefault: name === 'main',
                    })),
                getLatestCommit: async (owner: string, repo: string, branch: string) => {
                    const [latest] = log(remotes, { owner, repo }, ['-1', `refs/heads/${branch}`]);
                    return latest ?? null;
                },
                getRepositoryTree: async (owner: string, repo: string, ref: string) => {
                    const files = runGit(
                        ['ls-tree', '-r', '--name-only', `refs/heads/${ref}`],
                        remotes.dir({ owner, repo }),
                    );
                    return {
                        entries: files.split('\n').map((file) => ({ path: file, type: 'blob' })),
                        truncated: false,
                    };
                },
                // The default branch's commits that touch `file`, newest first.
                listFileCommits: async (
                    owner: string,
                    repo: string,
                    file: string,
                    _options: unknown,
                    limit: number,
                ) => {
                    if (commitListFailure) {
                        throw commitListFailure;
                    }
                    const repository = { owner, repo };
                    if (Object.keys(heads(remotes, repository)).length === 0) {
                        return [];
                    }
                    return log(remotes, repository, ['-n', String(limit), 'HEAD', '--', file]);
                },
                // GitHub answers a sha only when the repository holds that commit.
                getCommitShaForRef: async (owner: string, repo: string, sha: string) => {
                    try {
                        runGit(['cat-file', '-e', `${sha}^{commit}`], remotes.dir({ owner, repo }));
                        return sha;
                    } catch {
                        return null;
                    }
                },
            });

            const works = {
                findOtherWorksResolvingToRepository: jest.fn().mockResolvedValue([]),
                findOtherWebsiteWorks: jest.fn().mockResolvedValue([]),
                hasFinishedGeneration: jest.fn().mockResolvedValue(false),
                findById: jest.fn().mockResolvedValue(null),
                update: jest.fn().mockResolvedValue(null),
            };
            const branchSync = {
                syncFromTemplate: jest.fn().mockResolvedValue({
                    totalBranches: 1,
                    synced: 1,
                    skipped: 0,
                    errors: 0,
                    results: [],
                }),
                addMissingFromTemplate: jest.fn().mockResolvedValue({
                    totalBranches: 1,
                    synced: 0,
                    skipped: 1,
                    errors: 0,
                    results: [],
                }),
            };
            const resolver = {
                resolve: jest.fn().mockResolvedValue(TEMPLATE_CONFIG),
                resolveForWork: jest.fn().mockResolvedValue(TEMPLATE_CONFIG),
            };
            service = new WebsiteGeneratorService(
                facade,
                branchSync as unknown as BranchSyncService,
                resolver as unknown as WebsiteTemplateResolverService,
                undefined,
                works as unknown as WorkRepository,
            );
            // GitHub's own delay before a new repository answers is not under test.
            jest.spyOn(service as never, 'waitForTargetRepository' as never).mockResolvedValue(
                undefined as never,
            );
            warnings = [];
            jest.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
                warnings.push(String(message));
            });
        });

        afterEach(async () => {
            jest.restoreAllMocks();
            await new Promise<void>((resolve) => server.close(() => resolve()));
            await fsp.rm(root, { recursive: true, force: true });
        });

        it('refuses it for a Work made in the app and writes nothing to it', async () => {
            await expect(
                service.initialize(
                    bakeryWork({ imported: false }),
                    user,
                    WebsiteRepositoryCreationMethod.DUPLICATE,
                ),
            ).rejects.toMatchObject({
                response: {
                    code: 'website_repository_not_owned',
                    message: expect.stringContaining(
                        'Rename or move that repository on GitHub, or create this Work again under another name',
                    ),
                },
            });

            expect(heads(remotes, WEBSITE)).toEqual(maraHeads);
            expect(exists(remotes, { owner: OWNER, repo: UNIQUE_NAME })).toBe(false);
        });

        it('gives an imported Work its own name and leaves the repository that was there as it was', async () => {
            const work = bakeryWork({ imported: true });

            await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

            expect(heads(remotes, WEBSITE)).toEqual(maraHeads);
            expect(work.getWebsiteRepo()).toBe(UNIQUE_NAME);
            expect(heads(remotes, { owner: OWNER, repo: UNIQUE_NAME })).toEqual({
                main: templateMain,
            });
        });

        it('recognises the website a run made from the template for a Work with no record', async () => {
            const website = { owner: OWNER, repo: 'tools-website' };
            const work = bakeryWork({ imported: false });
            Object.assign(work, { slug: 'tools', getWebsiteRepo: () => website.repo });
            await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);
            // Since then the person published a post, and the Work lost its record, as every Work
            // from before the record has none.
            remotes.commitFiles(
                website,
                'main',
                {
                    'package.json': '{ "name": "directory-web-template", "version": "2.0.0" }\n',
                    'app/page.tsx': 'template page\n',
                    'content/posts/opening.md': 'We open on Monday.\n',
                },
                remotes.tip(website, 'main'),
            );
            Object.assign(work, { websiteRepositoryFullName: null, websiteRepositoryId: null });
            warnings = [];

            await service.initialize(work, user, WebsiteRepositoryCreationMethod.DUPLICATE);

            expect(work.getWebsiteRepo()).toBe('tools-website');
            expect(warnings).toContainEqual(
                expect.stringContaining(
                    `reused because it holds commit ${templateMain.slice(0, 7)} of the template ever-works/directory-web-template`,
                ),
            );
        });

        it('stops before anything is written when GitHub does not answer the check', async () => {
            commitListFailure = providerError(502, 'Bad gateway');

            await expect(
                service.initialize(
                    bakeryWork({ imported: true }),
                    user,
                    WebsiteRepositoryCreationMethod.DUPLICATE,
                ),
            ).rejects.toMatchObject({
                response: {
                    code: 'website_repository_check_failed',
                    message: expect.stringContaining('Run it again in a few minutes.'),
                },
            });

            expect(heads(remotes, WEBSITE)).toEqual(maraHeads);
            expect(exists(remotes, { owner: OWNER, repo: UNIQUE_NAME })).toBe(false);
        });
    },
);
