import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { BranchSyncService } from './branch-sync.service';
import { WebsiteUpdateService } from './website-update.service';
import {
    BareRemotes,
    hasGit,
    serveGitHttpBackend,
    type Coordinates,
} from './__tests__/website-update.git-backend.fixture';

/**
 * A website on the beta version whose template's beta branch still exists but lost all its files.
 * The update copies the template's `main`, then the branch sync mirrors the beta branch onto the
 * website's `main` with a force push, so an emptied beta branch used to empty the website.
 *
 * The real `GitFacadeService`, `BranchSyncService` and `GitOperations` run against bare
 * repositories served by `git http-backend`; only the provider's REST answers are stubbed.
 * Skipped without `git`.
 */

jest.setTimeout(120_000);

const TEMPLATE = { owner: 'ever-works', repo: 'directory-web-template' };
const WEBSITE = { owner: 'acme', repo: 'memes-website' };

const WEBSITE_FILES = {
    'README.md': 'the website as Marie left it\n',
    'app/page.tsx': 'her page\n',
};
const TEMPLATE_FILES = {
    'README.md': 'new\n',
    'app/page.tsx': 'new page\n',
};
const BETA_FILES = {
    'README.md': 'beta\n',
    'app/page.tsx': 'beta page\n',
};

function makeWork() {
    return {
        id: 'work-memes',
        user: { id: 'user-of-work-memes' },
        gitProvider: 'github',
        websiteTemplateUseBeta: true,
        getRepoOwner: () => WEBSITE.owner,
        getWebsiteRepo: () => WEBSITE.repo,
        resolveCommitter: () => ({ name: 'work-memes', email: 'work-memes@example.invalid' }),
    } as any;
}

(hasGit ? describe : describe.skip)('BranchSyncService, a template branch with no files', () => {
    const work = makeWork();
    const user = { id: 'caller' } as any;

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let service: WebsiteUpdateService;

    /** The provider's branch list, with each head, as GitHub answers it. */
    function listBranches(owner: string, repo: string) {
        const repository: Coordinates = { owner, repo };
        return remotes
            .branches(repository)
            .map((name) => ({ name, commit: remotes.tip(repository, name) }));
    }

    function latestCommit(owner: string, repo: string, branch: string) {
        const repository: Coordinates = { owner, repo };
        const known = remotes.branches(repository).includes(branch);
        if (!known) {
            return null;
        }
        return { sha: remotes.tip(repository, branch) };
    }

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-branch-sync-empty-branch-'));
        remotes = new BareRemotes(root);
        await remotes.create(TEMPLATE);
        await remotes.create(WEBSITE);

        server = await serveGitHttpBackend(remotes.gitRoot);
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        const provider = new GitOperations(
            () => ({ username: 'x-access-token', password: 'token' }),
            (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
            { baseDir: path.join(root, 'work') },
        );
        const facade = new GitFacadeService(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        Object.assign(facade, {
            resolvePluginAndToken: async () => ({ plugin: provider, token: 'token' }),
            getPlugin: async () => provider,
            repositoryExists: async () => true,
            listBranches: async (owner: string, repo: string) => listBranches(owner, repo),
            getLatestCommit: async (owner: string, repo: string, branch: string) =>
                latestCommit(owner, repo, branch),
            updateRepository: async () => undefined,
        });

        const resolver = {
            resolveForWork: async () => ({
                id: 'classic',
                name: 'Classic',
                description: 'desc',
                ...TEMPLATE,
                branch: 'main',
                syncBranches: ['main', 'stage'],
                betaBranch: 'stage',
            }),
        } as any;
        const branchSync = new BranchSyncService(facade, resolver);
        service = new WebsiteUpdateService(facade, branchSync, resolver);
        for (const logged of [service, branchSync]) {
            jest.spyOn((logged as any).logger, 'warn').mockImplementation(() => undefined);
            jest.spyOn((logged as any).logger, 'error').mockImplementation(() => undefined);
            jest.spyOn((logged as any).logger, 'log').mockImplementation(() => undefined);
        }
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    it("keeps the template's main on the website when the beta branch lost all its files", async () => {
        remotes.commitFiles(TEMPLATE, 'main', TEMPLATE_FILES);
        const beta = remotes.commitFiles(TEMPLATE, 'stage', BETA_FILES);
        remotes.commitFiles(TEMPLATE, 'stage', {}, beta);
        remotes.commitFiles(WEBSITE, 'main', WEBSITE_FILES);

        const result = await service.updateRepository(work, user);

        expect(result.method).toBe('duplicate');
        expect(remotes.tree(WEBSITE, 'main')).toBe(remotes.tree(TEMPLATE, 'main'));
        expect(remotes.branches(WEBSITE)).toEqual(['main']);
        expect(result.branchSync?.errors).toBe(2);
        expect(result.branchSync?.results).toContainEqual({
            branch: 'stage',
            status: 'error',
            message:
                "The branch 'stage' of the template ever-works/directory-web-template has no files, so it was not copied to the branch 'main' of the website.",
        });
    });

    it('still puts the beta branch on the website when it has files', async () => {
        remotes.commitFiles(TEMPLATE, 'main', TEMPLATE_FILES);
        const beta = remotes.commitFiles(TEMPLATE, 'stage', BETA_FILES);
        remotes.commitFiles(WEBSITE, 'main', WEBSITE_FILES);

        const result = await service.updateRepository(work, user);

        expect(result.branchSync?.errors).toBe(0);
        expect(remotes.tip(WEBSITE, 'main')).toBe(beta);
        expect(remotes.tip(WEBSITE, 'stage')).toBe(beta);
    });
});
