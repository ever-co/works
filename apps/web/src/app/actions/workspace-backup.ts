'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { ApiResponseError } from '@/lib/api/server-api';
import { workspaceBackupAPI } from '@/lib/api/workspace-backup';
import type {
    CreateWorkspaceBackupOutcome,
    CurrentWorkspaceBackup,
    WorkspaceBackupDownloadLink,
    WorkspaceBackupOverview,
} from '@/lib/api/workspace-backup.types';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';

/** `code` is the API's own code, so the page can say in its language what happened. */
type BackupActionResult<T> = { success: true; data: T } | { success: false; code: string | null };

const backupIdSchema = z.string().min(1).max(64);
const createOptionsSchema = z.object({ includeFullHistory: z.boolean() });
const rateLimitSchema = z.object({ retryAt: z.string(), limit: z.number() });

async function ensureAuth(): Promise<void> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);
}

function failure(error: unknown): { success: false; code: string | null } {
    const code = error instanceof ApiResponseError ? error.code : undefined;
    return { success: false, code: code ?? null };
}

export async function getWorkspaceBackupOverview(): Promise<
    BackupActionResult<WorkspaceBackupOverview>
> {
    await ensureAuth();
    try {
        const current = await workspaceBackupAPI.current();
        if (!current.isOwner) {
            // The list refuses everyone but the owner, and the card says so instead.
            return { success: true, data: { ...current, history: [], hasOlderHistory: false } };
        }
        const page = await workspaceBackupAPI.list();
        return {
            success: true,
            data: {
                ...current,
                history: page.backups,
                hasOlderHistory: page.nextCursor !== null,
            },
        };
    } catch (error) {
        return failure(error);
    }
}

export async function getCurrentWorkspaceBackup(): Promise<
    BackupActionResult<CurrentWorkspaceBackup>
> {
    await ensureAuth();
    try {
        return { success: true, data: await workspaceBackupAPI.current() };
    } catch (error) {
        return failure(error);
    }
}

/** A refused start that the card has its own state for is an outcome, not a failure. */
function refusedStart(error: unknown): CreateWorkspaceBackupOutcome | null {
    if (!(error instanceof ApiResponseError)) return null;
    if (error.code === 'backup_storage_unconfigured') return { kind: 'unavailable' };
    if (error.code !== 'backup_rate_limited') return null;

    const parsed = rateLimitSchema.safeParse(error.details);
    if (!parsed.success) return null;
    return { kind: 'rate_limited', ...parsed.data };
}

export async function createWorkspaceBackup(options: {
    includeFullHistory: boolean;
}): Promise<BackupActionResult<CreateWorkspaceBackupOutcome>> {
    await ensureAuth();
    const parsed = createOptionsSchema.safeParse(options);
    if (!parsed.success) return { success: false, code: null };

    try {
        const answer = await workspaceBackupAPI.create(parsed.data);
        const kind = answer.adopted ? 'adopted' : 'started';
        return { success: true, data: { kind, backup: answer.backup } };
    } catch (error) {
        const refused = refusedStart(error);
        if (refused) return { success: true, data: refused };
        return failure(error);
    }
}

export async function cancelWorkspaceBackup(id: string): Promise<BackupActionResult<null>> {
    await ensureAuth();
    const parsed = backupIdSchema.safeParse(id);
    if (!parsed.success) return { success: false, code: null };

    try {
        await workspaceBackupAPI.cancel(parsed.data);
        return { success: true, data: null };
    } catch (error) {
        return failure(error);
    }
}

export async function deleteWorkspaceBackupFile(id: string): Promise<BackupActionResult<null>> {
    await ensureAuth();
    const parsed = backupIdSchema.safeParse(id);
    if (!parsed.success) return { success: false, code: null };

    try {
        await workspaceBackupAPI.deleteFile(parsed.data);
        return { success: true, data: null };
    } catch (error) {
        return failure(error);
    }
}

export async function getWorkspaceBackupDownloadLink(
    id: string,
): Promise<BackupActionResult<WorkspaceBackupDownloadLink>> {
    await ensureAuth();
    const parsed = backupIdSchema.safeParse(id);
    if (!parsed.success) return { success: false, code: null };

    try {
        return { success: true, data: await workspaceBackupAPI.downloadLink(parsed.data) };
    } catch (error) {
        return failure(error);
    }
}
