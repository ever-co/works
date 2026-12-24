import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Logger } from '@nestjs/common';
import { GitOperations } from '@ever-works/plugin/git';
import { GitFacadeService } from '../facades/git.facade';
import {
    BareRemotes,
    hasGit,
    runGit,
    serveGitHttpBackend,
    type Coordinates,
} from '../generators/website-generator/__tests__/website-update.git-backend.fixture';
import { GitHubSyncService } from './github-sync.service';
import type { AccountExportPayload } from './types';

const BACKUP: Coordinates = { owner: 'nadia', repo: 'ever-works-config' };

/**
 * Nadia backs up her account to a repository whose host names `trunk` as its default branch.
 * The real `GitFacadeService` and `GitOperations` run against a bare repository served by
 * `git http-backend`; only the provider's REST answer about the repository is stubbed.
 */
(hasGit ? describe : describe.skip)('GitHub Sync and the default branch of its repository', () => {
    let root: string;
    let remotes: BareRemotes;
    let server: Server;
    let checkouts = 0;
    let previewImport: jest.Mock;

    const syncConfigRepository = {
        findByUser: jest.fn(async () => ({
            repoOwner: BACKUP.owner,
            repoName: BACKUP.repo,
            includeSecrets: false,
        })),
        updateLastPush: jest.fn(async () => undefined),
        updateLastPull: jest.fn(async () => undefined),
        updateError: jest.fn(async () => undefined),
    };

    function exported(): AccountExportPayload {
        return {
            version: 1,
            exportedAt: '2026-12-24T09:00:00.000Z',
            includesSecrets: false,
            data: {
                profile: { username: 'nadia', email: 'nadia@example.com' },
                works: [],
                userPlugins: [],
            },
        };
    }

    jest.setTimeout(60_000);

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'ew-sync-branch-'));
        remotes = new BareRemotes(root);
        await fs.mkdir(remotes.gitRoot, { recursive: true });
        server = await serveGitHttpBackend(remotes.gitRoot);
        await remotes.create(BACKUP);
        previewImport = jest.fn(async () => ({ valid: true }));
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(root, { recursive: true, force: true });
    });

    /** A sync of its own, on a checkout folder no earlier sync used. */
    function makeSync(): GitHubSyncService {
        checkouts += 1;
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const provider = new GitOperations(
            () => ({ username: 'x-access-token', password: 'token' }),
            (owner, repo) => `${baseUrl}/${owner}/${repo}.git`,
            { baseDir: path.join(root, `work-${checkouts}`) },
        );
        const gitFacade = new GitFacadeService(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        Object.assign(gitFacade, {
            resolvePluginAndToken: async () => ({ plugin: provider, token: 'token' }),
            getPlugin: async () => provider,
            getRepository: async () => ({
                owner: BACKUP.owner,
                name: BACKUP.repo,
                fullName: `${BACKUP.owner}/${BACKUP.repo}`,
                defaultBranch: remotes.defaultBranch(BACKUP),
                isPrivate: true,
            }),
        });
        const sync = new GitHubSyncService(
            gitFacade,
            {} as never,
            {
                findById: async () => ({ username: 'nadia', email: 'nadia@example.com' }),
            } as never,
            syncConfigRepository as never,
            { exportAccountData: async () => exported() } as never,
            { previewImport } as never,
        );
        const { logger } = sync as unknown as { logger: Logger };
        jest.spyOn(logger, 'log').mockImplementation(() => undefined);
        return sync;
    }

    function readPushed(branch: string, file: string): string {
        return runGit(['show', `${branch}:${file}`], remotes.dir(BACKUP));
    }

    it('makes the first push of an empty repository on the branch its host names', async () => {
        remotes.setDefaultBranch(BACKUP, 'trunk');

        await makeSync().pushToGitHub('user-2');

        expect(remotes.branches(BACKUP)).toEqual(['trunk']);
        expect(JSON.parse(readPushed('trunk', 'profile.json'))).toMatchObject({
            username: 'nadia',
        });
    });

    it('keeps pushing to the branch a backup repository already has', async () => {
        remotes.commitFiles(BACKUP, 'backups', { 'README.md': 'Her backups\n' });
        remotes.setDefaultBranch(BACKUP, 'backups');

        await makeSync().pushToGitHub('user-2');

        expect(remotes.branches(BACKUP)).toEqual(['backups']);
        expect(readPushed('backups', 'README.md')).toBe('Her backups');
        expect(JSON.parse(readPushed('backups', 'profile.json'))).toMatchObject({
            username: 'nadia',
        });
    });

    it('pulls the backup back from the branch the push wrote', async () => {
        remotes.setDefaultBranch(BACKUP, 'trunk');
        await makeSync().pushToGitHub('user-2');

        await makeSync().pullFromGitHub('user-2');

        expect(previewImport).toHaveBeenCalledWith(
            'user-2',
            expect.objectContaining({
                data: expect.objectContaining({
                    profile: expect.objectContaining({ username: 'nadia' }),
                }),
            }),
        );
    });
});
