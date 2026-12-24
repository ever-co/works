import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { WebsiteRepositoryCreationMethod } from '../../items-generator/dto/create-items-generator.dto';
import type { User } from '../../entities/user.entity';
import type { Work } from '../../entities/work.entity';
import { BranchSyncService } from './branch-sync.service';
import { WebsiteGeneratorService } from './website-generator.service';
import type { WebsiteTemplateResolverService } from './website-template-resolver.service';
import { WebsiteUpdateService } from './website-update.service';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
    type Coordinates,
} from './__tests__/website-update.git-backend.fixture';

/**
 * The website step of a later generation run, against real repositories.
 *
 * Mara's Work "Bakery" was generated once: `mara/bakery-website` holds the template. Since then
 * Mara fixed a page on `main` and pushes their own design on the branch `my-design`, as the
 * docs advise. Every later run (the schedule, Update, an import or a source sync) set the whole
 * repository back to the template and deleted `my-design`, with "Update automatically" off too.
 *
 * The real `GitFacadeService`, `GitOperations` and `BranchSyncService` run against bare
 * repositories served by `git http-backend`; only the provider's REST answers are stubbed, and
 * they read and change the same bare repositories. Skipped without the `git` binary.
 */

jest.setTimeout(180_000);

const TEMPLATE = { owner: 'ever-works', repo: 'directory-web-template' };
const WEBSITE = { owner: 'mara', repo: 'bakery-website' };
const WEBSITE_ID = '4242';

const TEMPLATE_CONFIG = {
    id: 'classic',
    name: 'Classic',
    description: 'Classic template',
    ...TEMPLATE,
    branch: 'main',
    syncBranches: ['main', 'stage', 'develop'],
    betaBranch: 'stage',
};

const user = { id: 'user-mara' } as User;

function bakeryWork(autoUpdate: boolean): Work {
    const work = {
        id: '7b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d',
        name: 'Bakery',
        slug: 'bakery',
        gitProvider: 'github',
        organization: false,
        user: { id: 'user-mara' },
        websiteTemplateAutoUpdate: autoUpdate,
        websiteTemplateUseBeta: false,
        websiteRepositoryFullName: `${WEBSITE.owner}/${WEBSITE.repo}`,
        websiteRepositoryId: WEBSITE_ID,
        getRepoOwner: () => WEBSITE.owner,
        getWebsiteRepo: () => WEBSITE.repo,
        resolveCommitter: () => ({ name: 'Mara Lind', email: 'mara@example.com' }),
    };
    return work as unknown as Work;
}

/** Every branch of a bare repository with its tip, as the provider lists them. */
function heads(
    remotes: BareRemotes,
    repository: Coordinates,
): Array<{ name: string; commit: string }> {
    const names = remotes.branches(repository).filter((name) => name !== '');
    return names.map((name) => ({ name, commit: remotes.tip(repository, name) }));
}

function providerError(status: number, message: string): Error {
    return Object.assign(new Error(message), { status });
}

(hasGit ? describe : describe.skip)('WebsiteGeneratorService, the website step of a run', () => {
    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let service: WebsiteGeneratorService;
    let facade: GitFacadeService;
    let template: { main: string; stage: string; develop: string };
    let branchListFailure: Error | null;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-website-runs-'));
        remotes = new BareRemotes(root);
        branchListFailure = null;

        await remotes.create(TEMPLATE);
        const main = remotes.commitFiles(TEMPLATE, 'main', {
            'README.md': 'template\n',
            'app/page.tsx': 'template page\n',
        });
        template = {
            main,
            stage: remotes.commitFiles(TEMPLATE, 'stage', { 'README.md': 'stage\n' }, main),
            develop: remotes.commitFiles(TEMPLATE, 'develop', { 'README.md': 'develop\n' }, main),
        };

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
                const coordinates = { owner: WEBSITE.owner, repo: options.name };
                const existed = await remotes.exists(coordinates);
                if (!existed) {
                    await remotes.create(coordinates);
                }
                const answer = {
                    owner: coordinates.owner,
                    name: coordinates.repo,
                    fullName: `${coordinates.owner}/${coordinates.repo}`,
                    defaultBranch: 'main',
                    isPrivate: true,
                    url: `https://github.com/${coordinates.owner}/${coordinates.repo}`,
                    cloneUrl: `https://github.com/${coordinates.owner}/${coordinates.repo}.git`,
                };
                if (existed) {
                    return answer;
                }
                return { ...answer, id: WEBSITE_ID };
            },
            // GitHub's "generate from template": every template branch, in a repository it makes.
            createRepositoryFromTemplate: async (
                templateOwner: string,
                templateRepo: string,
                options: { name: string },
            ) => {
                const coordinates = { owner: WEBSITE.owner, repo: options.name };
                await remotes.create(coordinates);
                runGit(
                    ['push', '--quiet', remotes.dir(coordinates), 'refs/heads/*:refs/heads/*'],
                    remotes.dir({ owner: templateOwner, repo: templateRepo }),
                );
                return {
                    owner: coordinates.owner,
                    name: coordinates.repo,
                    fullName: `${coordinates.owner}/${coordinates.repo}`,
                    id: WEBSITE_ID,
                };
            },
            getRepositoryIdentity: async (owner: string, repo: string) => ({
                id: WEBSITE_ID,
                fullName: `${owner}/${repo}`,
            }),
            // GitHub's read of a repository by its name, which a run asks for its recorded website.
            getRepository: async (owner: string, repo: string) => {
                const exists = await remotes.exists({ owner, repo });
                if (!exists) {
                    return null;
                }
                return {
                    owner,
                    name: repo,
                    fullName: `${owner}/${repo}`,
                    defaultBranch: 'main',
                    isPrivate: true,
                    url: `https://github.com/${owner}/${repo}`,
                    cloneUrl: `https://github.com/${owner}/${repo}.git`,
                };
            },
            repositoryExists: async (owner: string, repo: string) =>
                remotes.exists({ owner, repo }),
            listBranches: async (owner: string, repo: string) => {
                const isWebsite = owner === WEBSITE.owner && repo === WEBSITE.repo;
                if (isWebsite && branchListFailure) {
                    throw branchListFailure;
                }
                return heads(remotes, { owner, repo });
            },
            deleteBranch: async (owner: string, repo: string, name: string) =>
                remotes.deleteBranch({ owner, repo }, name),
            updateRepository: async (
                owner: string,
                repo: string,
                changes: { defaultBranch?: string },
            ) => {
                if (changes.defaultBranch) {
                    remotes.setDefaultBranch({ owner, repo }, changes.defaultBranch);
                }
                return {};
            },
            getLatestCommit: async (owner: string, repo: string, branch: string) => ({
                sha: remotes.tip({ owner, repo }, branch),
            }),
        });

        const resolver = {
            resolve: async () => TEMPLATE_CONFIG,
            resolveForWork: async () => TEMPLATE_CONFIG,
        } as unknown as WebsiteTemplateResolverService;
        const branchSync = new BranchSyncService(facade, resolver);
        const update = new WebsiteUpdateService(facade, branchSync, resolver);
        service = new WebsiteGeneratorService(
            facade,
            branchSync,
            resolver,
            undefined,
            undefined,
            update,
        );
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    /** The website after its first run, then Mara's own work on `main` and `my-design`. */
    async function marasWebsite(): Promise<{ main: string; myDesign: string }> {
        await remotes.create(WEBSITE);
        const generated = remotes.commitFiles(WEBSITE, 'main', {
            'README.md': 'template\n',
            'app/page.tsx': 'template page\n',
        });
        remotes.commitFiles(WEBSITE, 'stage', { 'README.md': 'stage\n' }, generated);
        remotes.commitFiles(WEBSITE, 'develop', { 'README.md': 'develop\n' }, generated);
        const main = remotes.commitFiles(
            WEBSITE,
            'main',
            { 'README.md': 'template\n', 'app/page.tsx': 'opening hours fixed by Mara\n' },
            generated,
        );
        const myDesign = remotes.commitFiles(
            WEBSITE,
            'my-design',
            { 'README.md': 'template\n', 'app/page.tsx': 'the new design\n' },
            main,
        );
        return { main, myDesign };
    }

    it('leaves Mara’s website as it is when "Update automatically" is off', async () => {
        const before = await marasWebsite();
        const branchesBefore = heads(remotes, WEBSITE);

        await service.initialize(bakeryWork(false), user);

        expect(remotes.tip(WEBSITE, 'main')).toBe(before.main);
        expect(remotes.tip(WEBSITE, 'my-design')).toBe(before.myDesign);
        expect(heads(remotes, WEBSITE)).toEqual(branchesBefore);
    });

    it('updates the three branches from the template and keeps Mara’s own branch when it is on', async () => {
        const before = await marasWebsite();

        await service.initialize(bakeryWork(true), user);

        expect(remotes.tip(WEBSITE, 'main')).toBe(template.main);
        expect(remotes.tip(WEBSITE, 'stage')).toBe(template.stage);
        expect(remotes.tip(WEBSITE, 'develop')).toBe(template.develop);
        expect(remotes.tip(WEBSITE, 'my-design')).toBe(before.myDesign);
    });

    it('sets up a website the run created: the template on all three branches', async () => {
        await service.initialize(bakeryWork(false), user);

        expect(heads(remotes, WEBSITE)).toEqual([
            { name: 'develop', commit: template.develop },
            { name: 'main', commit: template.main },
            { name: 'stage', commit: template.stage },
        ]);
        expect(remotes.defaultBranch(WEBSITE)).toBe('main');
    });

    it('sets up a website that exists without a single branch', async () => {
        await remotes.create(WEBSITE);

        await service.initialize(bakeryWork(false), user);

        expect(remotes.tip(WEBSITE, 'main')).toBe(template.main);
        expect(remotes.tip(WEBSITE, 'stage')).toBe(template.stage);
        expect(remotes.tip(WEBSITE, 'develop')).toBe(template.develop);
    });

    it('finishes a first run that stopped after `main`: the missing branches are added, `main` is kept', async () => {
        await remotes.create(WEBSITE);
        const main = remotes.commitFiles(WEBSITE, 'main', {
            'README.md': 'template\n',
            'app/page.tsx': 'opening hours fixed by Mara\n',
        });

        await service.initialize(bakeryWork(false), user);

        expect(heads(remotes, WEBSITE)).toEqual([
            { name: 'develop', commit: template.develop },
            { name: 'main', commit: main },
            { name: 'stage', commit: template.stage },
        ]);
    });

    it('brings `main` back when Mara deleted it, and leaves her other branches alone', async () => {
        const before = await marasWebsite();
        remotes.setDefaultBranch(WEBSITE, 'my-design');
        remotes.deleteBranch(WEBSITE, 'main');
        const stage = remotes.tip(WEBSITE, 'stage');
        const develop = remotes.tip(WEBSITE, 'develop');

        await service.initialize(bakeryWork(false), user);

        expect(heads(remotes, WEBSITE)).toEqual([
            { name: 'develop', commit: develop },
            { name: 'main', commit: template.main },
            { name: 'my-design', commit: before.myDesign },
            { name: 'stage', commit: stage },
        ]);
    });

    it('still sets up the website it made when create-using-template falls back to a duplicate', async () => {
        remotes.commitFiles(
            TEMPLATE,
            'old-preview',
            { 'README.md': 'old preview\n' },
            template.main,
        );
        const clone = facade.cloneOrPull.bind(facade);
        let refused = false;
        jest.spyOn(facade, 'cloneOrPull').mockImplementation(async (cloneOptions, options) => {
            const isWebsite = cloneOptions.repo === WEBSITE.repo;
            if (isWebsite && !refused) {
                refused = true;
                throw new Error('the new repository is not readable yet');
            }
            return clone(cloneOptions, options);
        });

        await service.initialize(
            bakeryWork(false),
            user,
            WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE,
        );

        expect(refused).toBe(true);
        expect(heads(remotes, WEBSITE)).toEqual([
            { name: 'develop', commit: template.develop },
            { name: 'main', commit: template.main },
            { name: 'stage', commit: template.stage },
        ]);
    });

    it.each([
        ['a rate limit', providerError(429, 'API rate limit exceeded')],
        ['a server error', providerError(500, 'Server Error')],
    ])(
        'stops, and pushes nothing, when GitHub answers the branch list of the website with %s',
        async (_answer, failure) => {
            const before = await marasWebsite();
            const branchesBefore = heads(remotes, WEBSITE);
            branchListFailure = failure;

            await expect(service.initialize(bakeryWork(false), user)).rejects.toThrow(
                failure.message,
            );

            expect(remotes.tip(WEBSITE, 'main')).toBe(before.main);
            expect(heads(remotes, WEBSITE)).toEqual(branchesBefore);
        },
    );
});
