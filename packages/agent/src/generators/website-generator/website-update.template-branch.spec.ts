import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../../facades/git.facade';
import { WebsiteUpdateService } from './website-update.service';
import {
    BareRemotes,
    hasGit,
    serveGitHttpBackend,
    type Coordinates,
} from './__tests__/website-update.git-backend.fixture';

/**
 * A website update whose template has no such branch: a renamed default branch, a branch that was
 * removed, or a template that lives on `master`. The clone of a missing branch used to give an empty
 * checkout; the duplicate method then failed, and the template method deleted every file of the
 * website, copied nothing and force-pushed the empty tree.
 *
 * The real `GitFacadeService` and `GitOperations` run against bare repositories served by
 * `git http-backend`; only the provider's REST answers are stubbed. Skipped without `git`.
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

function makeWork() {
    return {
        id: 'work-memes',
        user: { id: 'user-of-work-memes' },
        gitProvider: 'github',
        getRepoOwner: () => WEBSITE.owner,
        getWebsiteRepo: () => WEBSITE.repo,
        resolveCommitter: () => ({ name: 'work-memes', email: 'work-memes@example.invalid' }),
    } as any;
}

(hasGit ? describe : describe.skip)('WebsiteUpdateService, a template without the branch', () => {
    const work = makeWork();
    const user = { id: 'caller' } as any;

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let templateBranch: string;
    let service: WebsiteUpdateService;

    /** The provider answers `null` for a branch the repository does not have, as GitHub's does. */
    function latestCommit(owner: string, repo: string, branch: string) {
        const repository: Coordinates = { owner, repo };
        const known = remotes.branches(repository).includes(branch);
        if (!known) {
            return null;
        }
        return { sha: remotes.tip(repository, branch) };
    }

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-website-template-branch-'));
        remotes = new BareRemotes(root);
        await remotes.create(TEMPLATE);
        await remotes.create(WEBSITE);
        templateBranch = 'main';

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
            listBranches: async () => [],
            getLatestCommit: async (owner: string, repo: string, branch: string) =>
                latestCommit(owner, repo, branch),
        });

        service = new WebsiteUpdateService(
            facade,
            { syncFromTemplate: async () => null } as any,
            {
                resolveForWork: async () => ({
                    id: 'classic',
                    ...TEMPLATE,
                    branch: templateBranch,
                }),
            } as any,
        );
        jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);
        jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    it('leaves the website as it is and says which branch is missing', async () => {
        remotes.commitFiles(TEMPLATE, 'master', TEMPLATE_FILES);
        remotes.setDefaultBranch(TEMPLATE, 'master');
        const website = remotes.commitFiles(WEBSITE, 'main', WEBSITE_FILES);

        await expect(service.updateRepository(work, user)).rejects.toThrow(
            "The template ever-works/directory-web-template has no branch 'main', so the website was not changed.",
        );

        expect(remotes.branches(WEBSITE)).toEqual(['main']);
        expect(remotes.tip(WEBSITE, 'main')).toBe(website);
    });

    it('leaves the website as it is when the template repository is empty', async () => {
        const website = remotes.commitFiles(WEBSITE, 'main', WEBSITE_FILES);

        await expect(service.updateRepository(work, user)).rejects.toThrow(
            "The branch 'main' of the template ever-works/directory-web-template has no files, so the website was not changed.",
        );

        expect(remotes.tip(WEBSITE, 'main')).toBe(website);
    });

    it('leaves the website as it is when the last commit of the template removed every file', async () => {
        const template = remotes.commitFiles(TEMPLATE, 'main', TEMPLATE_FILES);
        remotes.commitFiles(TEMPLATE, 'main', {}, template);
        const website = remotes.commitFiles(WEBSITE, 'main', WEBSITE_FILES);

        await expect(service.updateRepository(work, user)).rejects.toThrow(
            "The branch 'main' of the template ever-works/directory-web-template has no files, so the website was not changed.",
        );

        expect(remotes.tip(WEBSITE, 'main')).toBe(website);
    });

    it('updates a website from a template on master', async () => {
        const template = remotes.commitFiles(TEMPLATE, 'master', TEMPLATE_FILES);
        remotes.setDefaultBranch(TEMPLATE, 'master');
        remotes.commitFiles(WEBSITE, 'master', WEBSITE_FILES);
        remotes.setDefaultBranch(WEBSITE, 'master');
        templateBranch = 'master';

        const result = await service.updateRepository(work, user);

        expect(result.method).toBe('duplicate');
        expect(remotes.tip(WEBSITE, 'master')).toBe(template);
    });

    it('updates a website that is still empty', async () => {
        const template = remotes.commitFiles(TEMPLATE, 'main', TEMPLATE_FILES);

        const result = await service.updateRepository(work, user);

        expect(result.method).toBe('duplicate');
        expect(remotes.tip(WEBSITE, 'main')).toBe(template);
    });
});
