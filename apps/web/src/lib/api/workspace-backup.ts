import 'server-only';
import { serverFetch, serverMutation } from './server-api';
import type {
    CurrentWorkspaceBackup,
    WorkspaceBackup,
    WorkspaceBackupDownloadLink,
    WorkspaceBackupPage,
} from './workspace-backup.types';

const BACKUPS = '/account/backups';

function backupPath(id: string): string {
    return `${BACKUPS}/${encodeURIComponent(id)}`;
}

export const workspaceBackupAPI = {
    current: async () => serverFetch<CurrentWorkspaceBackup>(`${BACKUPS}/current`),

    list: async () => serverFetch<WorkspaceBackupPage>(BACKUPS),

    create: async (options: { includeFullHistory: boolean }) =>
        serverMutation<{ backup: WorkspaceBackup; adopted?: boolean }>({
            endpoint: BACKUPS,
            data: options,
            method: 'POST',
            wrapInData: false,
        }),

    cancel: async (id: string) =>
        serverMutation<{ cancelled: true }>({
            endpoint: `${backupPath(id)}/cancel`,
            data: {},
            method: 'POST',
            wrapInData: false,
        }),

    deleteFile: async (id: string) =>
        serverMutation<void>({
            endpoint: backupPath(id),
            data: {},
            method: 'DELETE',
            wrapInData: false,
        }),

    downloadLink: async (id: string) =>
        serverMutation<WorkspaceBackupDownloadLink>({
            endpoint: `${backupPath(id)}/download-link`,
            data: {},
            method: 'POST',
            wrapInData: false,
            changesNothing: true,
        }),
};
