'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    cancelWorkspaceBackup,
    createWorkspaceBackup,
    deleteWorkspaceBackupFile,
    getCurrentWorkspaceBackup,
    getWorkspaceBackupDownloadLink,
    getWorkspaceBackupOverview,
} from '@/app/actions/workspace-backup';
import type {
    CreateWorkspaceBackupOutcome,
    WorkspaceBackup,
    WorkspaceBackupOverview,
} from '@/lib/api/workspace-backup.types';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { withWorkspaceScopeQuery } from '@/lib/workspace-scope';
import { backupPollDelay, isBackupActive } from './workspace-backup.shared';

export type BackupCallResult<T> = { ok: true; data: T } | { ok: false; code: string | null };

/** Server actions reject when the web server does not answer; the card treats that as a refusal. */
async function call<T>(
    action: () => Promise<{ success: true; data: T } | { success: false; code: string | null }>,
): Promise<BackupCallResult<T>> {
    try {
        const result = await action();
        if (result.success) return { ok: true, data: result.data };
        return { ok: false, code: result.code };
    } catch {
        return { ok: false, code: null };
    }
}

/** The browser, not this page, owns a transfer that can take minutes. */
function startBrowserDownload(href: string): void {
    const link = document.createElement('a');
    link.href = href;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
}

/**
 * The backups of the workspace the page is in: read once, then only the running one is asked
 * about, every 5 seconds for 5 minutes and every 15 seconds after that, never in a hidden tab.
 */
export function useWorkspaceBackup() {
    const [overview, setOverview] = useState<WorkspaceBackupOverview | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    /** The backup that ended while this page was open. */
    const [finished, setFinished] = useState<WorkspaceBackup | null>(null);
    const scope = useWorkspaceScope();
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const reload = useCallback(async (): Promise<WorkspaceBackupOverview | null> => {
        const result = await call(getWorkspaceBackupOverview);
        if (!isMounted.current) return null;
        if (!result.ok) {
            setLoadFailed(true);
            return null;
        }
        setLoadFailed(false);
        setOverview(result.data);
        return result.data;
    }, []);

    useEffect(() => {
        void reload();
    }, [reload]);

    const current = overview?.backup ?? null;
    const isRunning = current !== null && isBackupActive(current);
    const runningId = isRunning ? current.id : null;

    const pollOnce = useCallback(
        async (id: string) => {
            const result = await call(getCurrentWorkspaceBackup);
            if (!isMounted.current || !result.ok) return;

            const answered = result.data.backup;
            const isStillRunning = answered?.id === id && isBackupActive(answered);
            if (isStillRunning) {
                setOverview((before) => (before ? { ...before, ...result.data } : before));
                return;
            }
            const next = await reload();
            const ended = next?.history.find((backup) => backup.id === id);
            if (ended && !isBackupActive(ended)) setFinished(ended);
        },
        [reload],
    );

    useEffect(() => {
        if (runningId === null) return;

        const watchedSince = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let isStopped = false;

        const scheduleNext = () => {
            clearTimeout(timer);
            if (isStopped || document.hidden) return;
            timer = setTimeout(ask, backupPollDelay(Date.now() - watchedSince));
        };
        const ask = async () => {
            await pollOnce(runningId);
            scheduleNext();
        };
        const onVisibilityChange = () => {
            clearTimeout(timer);
            if (!document.hidden) void ask();
        };

        scheduleNext();
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            isStopped = true;
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [runningId, pollOnce]);

    const create = useCallback(
        async (includeFullHistory: boolean) => {
            const result = await call<CreateWorkspaceBackupOutcome>(() =>
                createWorkspaceBackup({ includeFullHistory }),
            );
            if (!isMounted.current || !result.ok) return result;

            setFinished(null);
            const outcome = result.data;
            if (outcome.kind === 'unavailable') {
                setOverview((before) => (before ? { ...before, available: false } : before));
            }
            if (outcome.kind === 'started' || outcome.kind === 'adopted') {
                const { backup } = outcome;
                setOverview((before) => (before ? { ...before, backup } : before));
                // A start that ended at once leaves its record in the list only.
                if (!isBackupActive(backup)) await reload();
            }
            return result;
        },
        [reload],
    );

    const cancel = useCallback(
        async (id: string) => {
            const result = await call(() => cancelWorkspaceBackup(id));
            // It may have ended a moment before the cancel arrived: show what is true now.
            await reload();
            return result;
        },
        [reload],
    );

    const deleteFile = useCallback(
        async (id: string) => {
            const result = await call(() => deleteWorkspaceBackupFile(id));
            if (result.ok) await reload();
            return result;
        },
        [reload],
    );

    const download = useCallback(
        async (id: string) => {
            const result = await call(() => getWorkspaceBackupDownloadLink(id));
            if (!result.ok) {
                await reload();
                return result;
            }
            const { url } = result.data;
            startBrowserDownload(scope ? withWorkspaceScopeQuery(url, scope) : url);
            return result;
        },
        [reload, scope],
    );

    return { overview, loadFailed, finished, reload, create, cancel, deleteFile, download };
}

export type WorkspaceBackupControls = ReturnType<typeof useWorkspaceBackup>;
