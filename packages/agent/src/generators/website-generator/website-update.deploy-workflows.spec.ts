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
    runGit,
    serveGitHttpBackend,
} from './__tests__/website-update.git-backend.fixture';

/**
 * Marie changed a page of her bakery website by hand and her deploy workflow is an old one. The
 * update of the deploy workflows runs with the real Git code against a local Git server, as
 * `website-update.concurrent.spec.ts` does, and must leave her page and her commit in place.
 */

// Each update is several git requests, and each request starts a `git` process.
jest.setTimeout(120_000);

const TEMPLATE = { owner: 'ever-works', repo: 'directory-web-template' };
const BAKERY = { owner: 'marie', repo: 'bakery-website' };

const DEPLOY = '.github/workflows/deploy_prod.yaml';
const CALLED = '.github/workflows/deploy_vercel.yaml';
const CI = '.github/workflows/ci.yml';
const PAGE = 'app/page.tsx';
const FIRST_FILES = { [DEPLOY]: 'on: push\n', [CI]: 'name: old\n', [PAGE]: 'template page\n' };
const TEMPLATE_FILES = {
    [DEPLOY]: 'jobs:\n  site:\n    uses: ./.github/workflows/deploy_vercel.yaml\n',
    [CALLED]: 'on: workflow_dispatch\n',
    [CI]: 'name: new\n',
    [PAGE]: 'new template page\n',
};
const UPDATE = { branch: 'main', workflowFiles: ['deploy_prod.yaml'] };

(hasGit ? describe : describe.skip)('WebsiteUpdateService and the deploy workflows', () => {
    const user = { id: 'marie' } as any;
    const work = {
        id: 'work-bakery',
        user,
        gitProvider: 'github',
        getRepoOwner: () => BAKERY.owner,
        getWebsiteRepo: () => BAKERY.repo,
        resolveCommitter: () => ({ name: 'platform', email: 'platform@example.invalid' }),
    } as any;

    let root: string;
    let server: Server;
    let remotes: BareRemotes;
    let service: WebsiteUpdateService;
    let handMade: string;
    let branches: string[];
    let addMissingFromTemplate: jest.Mock;

    const fileOf = (file: string) => runGit(['show', `main:${file}`], remotes.dir(BAKERY));
    const history = () => runGit(['rev-list', 'main'], remotes.dir(BAKERY)).split('\n');

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-deploy-workflows-'));
        remotes = new BareRemotes(root);
        await remotes.create(TEMPLATE);
        await remotes.create(BAKERY);
        remotes.commitFiles(TEMPLATE, 'main', TEMPLATE_FILES);
        remotes.commitFiles(BAKERY, 'main', FIRST_FILES);
        handMade = remotes.commitFiles(
            BAKERY,
            'main',
            { ...FIRST_FILES, [PAGE]: "Marie's page\n" },
            'refs/heads/main^0',
        );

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
            listBranches: async () => branches.map((name) => ({ name })),
            getLatestCommit: async () => null,
            updateRepository: async () => undefined,
        });
        branches = ['main'];
        addMissingFromTemplate = jest.fn();
        service = new WebsiteUpdateService(
            facade,
            { syncFromTemplate: async () => null, addMissingFromTemplate } as any,
            {
                resolveForWork: async () => ({ id: 'classic', ...TEMPLATE, branch: 'main' }),
            } as any,
        );
        jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
        jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    it('keeps a page changed by hand, which the template sync replaces', async () => {
        await expect(service.updateDeployWorkflows(work, user, UPDATE)).resolves.toBe(true);

        expect(fileOf(DEPLOY)).toContain('deploy_vercel.yaml');
        expect(fileOf(CALLED)).toBe('on: workflow_dispatch');
        expect(fileOf(PAGE)).toBe("Marie's page");
        expect(fileOf(CI)).toBe('name: old');
        expect(history()).toContain(handMade);
        expect(history()).toHaveLength(3);

        // What a refused deploy start used to run instead.
        await service.updateRepository(work, user);
        expect(fileOf(PAGE)).toBe('new template page');
        expect(history()).not.toContain(handMade);
    });

    it('adds no commit when the workflows are the same already', async () => {
        await service.updateDeployWorkflows(work, user, UPDATE);
        const tip = remotes.tip(BAKERY, 'main');

        await expect(service.updateDeployWorkflows(work, user, UPDATE)).resolves.toBe(false);

        expect(remotes.tip(BAKERY, 'main')).toBe(tip);
    });

    it('creates nothing for a branch the website does not have', async () => {
        const missing = { ...UPDATE, branch: 'preview' };

        await expect(service.updateDeployWorkflows(work, user, missing)).rejects.toThrow();

        expect(remotes.branches(BAKERY)).toEqual(['main']);
        expect(remotes.tip(BAKERY, 'main')).toBe(handMade);
    });

    describe('addMissingStartFile', () => {
        const NEW_PROVIDER = {
            branch: 'main',
            workflowFiles: ['deploy_vercel.yaml', 'deploy_prod.yaml'],
        };

        it('adds one file in one commit and keeps every page', async () => {
            const update = await service.addMissingStartFile(work, user, NEW_PROVIDER);

            expect(update).toEqual({ added: [CALLED], isFilled: false });
            expect(fileOf(CALLED)).toBe('on: workflow_dispatch');
            expect(fileOf(PAGE)).toBe("Marie's page");
            // Older than the template's, but not asked for.
            expect(fileOf(DEPLOY)).toBe('on: push');
            expect(fileOf(CI)).toBe('name: old');
            expect(history()).toContain(handMade);
            expect(history()).toHaveLength(3);
        });

        it('leaves a start file alone that is there', async () => {
            const update = await service.addMissingStartFile(work, user, UPDATE);

            expect(update.added).toEqual([CALLED]);
            expect(fileOf(DEPLOY)).toBe('on: push');
        });

        it('adds nothing when the template has no such file', async () => {
            const unknown = { branch: 'main', workflowFiles: ['deploy_elsewhere.yaml'] };

            await expect(service.addMissingStartFile(work, user, unknown)).resolves.toEqual({
                added: [],
                isFilled: false,
            });
            expect(remotes.tip(BAKERY, 'main')).toBe(handMade);
        });

        it('takes the whole template only into a repository without any commit', async () => {
            branches = [];

            const update = await service.addMissingStartFile(work, user, NEW_PROVIDER);

            expect(update).toEqual({ added: [], isFilled: true });
            expect(fileOf(PAGE)).toBe('new template page');
        });

        it('adds the branch the website lacks and touches no other', async () => {
            const beta = { ...NEW_PROVIDER, branch: 'beta' };

            const update = await service.addMissingStartFile(work, user, beta);

            expect(update.isFilled).toBe(true);
            expect(addMissingFromTemplate).toHaveBeenCalledWith(work, user);
            expect(remotes.tip(BAKERY, 'main')).toBe(handMade);
        });
    });
});
