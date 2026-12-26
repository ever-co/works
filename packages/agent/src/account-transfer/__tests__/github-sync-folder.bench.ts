import { GitHubSyncService } from '../github-sync.service';
import { ExportUnreadParts } from '../export-unread-parts';
import type { UnreadPlace } from '../export-unread-parts';
import type { AccountExportPayload, ExportedWork } from '../types';
import type { ExportedSkill, ExportedTask } from '../agents-skills-tasks-types';

/** One part the export double fails to read, as the real export names and places it. */
export interface FailedRead {
    owner: string;
    part: string;
    place: UnreadPlace;
}

export interface AccountState {
    tasks?: ExportedTask[];
    skills?: ExportedSkill[];
    works?: ExportedWork[];
    failedReads?: FailedRead[];
    emptyRepositories?: string[];
    /** The export throws, as when the list of Works cannot be read. */
    exportFails?: boolean;
}

/**
 * GitHub Sync over the real folder `repoDir`: `push` syncs an account through an export
 * double, `pull` reads the folder back the way a restore does. Git is the only stand-in.
 */
export function makeFolderSync(repoDir: string) {
    const gitFacade = {
        cloneOrPull: jest.fn().mockResolvedValue(repoDir),
        addAll: jest.fn().mockResolvedValue(undefined),
        getStatus: jest.fn().mockResolvedValue([{ file: 'manifest.json' }]),
        commit: jest.fn().mockResolvedValue(undefined),
        push: jest.fn().mockResolvedValue(undefined),
    };
    const userRepository = {
        findById: jest.fn().mockResolvedValue({
            id: 'user-1',
            username: 'octocat',
            email: 'octocat@example.com',
        }),
    };
    const syncConfigRepository = {
        findByUser: jest.fn().mockResolvedValue({
            repoOwner: 'octocat',
            repoName: 'cfg',
            includeSecrets: false,
        }),
        updateLastPush: jest.fn().mockResolvedValue(undefined),
        updateError: jest.fn().mockResolvedValue(undefined),
    };
    const exportService = { exportAccountData: jest.fn() };
    const importService = { previewImport: jest.fn().mockResolvedValue({ valid: true }) };
    const sync = new GitHubSyncService(
        gitFacade as never,
        {} as never,
        userRepository as never,
        syncConfigRepository as never,
        exportService as never,
        importService as never,
    );

    /** Push the account as it is now, through an export that fails the reads given. */
    async function push(account: AccountState): Promise<string> {
        exportService.exportAccountData.mockImplementationOnce(
            async (_userId: string, _options: unknown, given?: ExportUnreadParts) => {
                if (account.exportFails) {
                    throw new Error('the list of Works could not be read');
                }
                const unread = given ?? new ExportUnreadParts();
                for (const failed of account.failedReads ?? []) {
                    unread.exportedWithout(failed.owner, failed.part, failed.place);
                }
                for (const workSlug of account.emptyRepositories ?? []) {
                    unread.foundEmptyRepository(workSlug);
                }
                const payload: AccountExportPayload = {
                    version: 2,
                    exportedAt: '2026-12-24T09:00:00.000Z',
                    includesSecrets: false,
                    data: {
                        profile: { username: 'octocat', email: 'octocat@example.com' },
                        works: account.works ?? [],
                        userPlugins: [],
                        tasks: account.tasks,
                        skills: account.skills,
                    },
                };
                if (unread.lines.length > 0) {
                    payload.notRead = unread.lines;
                }
                return payload;
            },
        );
        gitFacade.commit.mockClear();
        await sync.pushToGitHub('user-1', { includeTasks: true, includeTaskChat: true });
        return gitFacade.commit.mock.calls[0][2] as string;
    }

    /** Read the repository back the way a restore does, and give what it would import. */
    async function pull(): Promise<AccountExportPayload> {
        importService.previewImport.mockClear();
        await sync.pullFromGitHub('user-1');
        return importService.previewImport.mock.calls[0][1] as AccountExportPayload;
    }

    return { push, pull };
}
