import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aBackup, aRunningBackup, anOverview } from './__tests__/workspace-backup.test-data';

const actions = vi.hoisted(() => ({
    getWorkspaceBackupOverview: vi.fn(),
    getCurrentWorkspaceBackup: vi.fn(),
    createWorkspaceBackup: vi.fn(),
    cancelWorkspaceBackup: vi.fn(),
    deleteWorkspaceBackupFile: vi.fn(),
    getWorkspaceBackupDownloadLink: vi.fn(),
}));
vi.mock('@/app/actions/workspace-backup', () => actions);
vi.mock('next/navigation', () => ({ usePathname: () => '/org/acme/settings/data' }));

import { useWorkspaceBackup } from './useWorkspaceBackup';

const running = aRunningBackup();
const ended = aBackup({ id: running.id });

function answer<T>(data: T) {
    return { success: true as const, data };
}

function setTabHidden(isHidden: boolean) {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(isHidden);
    document.dispatchEvent(new Event('visibilitychange'));
}

async function pass(milliseconds: number) {
    await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

async function resumeTab() {
    await act(async () => {
        setTabHidden(true);
        setTabHidden(false);
        await vi.advanceTimersByTimeAsync(0);
    });
}

async function openPage() {
    const hook = renderHook(() => useWorkspaceBackup());
    await pass(0);
    return hook;
}

describe('following a running backup', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        actions.getWorkspaceBackupOverview.mockResolvedValue(
            answer(anOverview({ backup: running, history: [running] })),
        );
        actions.getCurrentWorkspaceBackup.mockResolvedValue(
            answer(anOverview({ backup: running })),
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it('asks every 5 seconds, and every 15 seconds after 5 minutes', async () => {
        await openPage();

        await pass(10_000);
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(2);

        await pass(290_000);
        actions.getCurrentWorkspaceBackup.mockClear();
        await pass(30_000);
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(2);
    });

    it('stays silent in a hidden tab and asks at once when the tab is shown again', async () => {
        await openPage();
        await act(async () => setTabHidden(true));
        await pass(60_000);
        expect(actions.getCurrentWorkspaceBackup).not.toHaveBeenCalled();

        await act(async () => setTabHidden(false));
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(1);
    });

    it('stops asking once the backup ended, and says which one ended', async () => {
        const { result } = await openPage();
        actions.getCurrentWorkspaceBackup.mockResolvedValue(answer(anOverview()));
        actions.getWorkspaceBackupOverview.mockResolvedValue(
            answer(anOverview({ history: [ended] })),
        );

        await pass(5_000);
        expect(result.current.finished?.id).toBe(running.id);

        actions.getCurrentWorkspaceBackup.mockClear();
        await pass(60_000);
        expect(actions.getCurrentWorkspaceBackup).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'clears backup details on ownership loss and preserves availability (%s)',
        async (available) => {
            const { result } = await openPage();
            actions.getCurrentWorkspaceBackup.mockResolvedValue(
                answer(anOverview({ isOwner: false, available })),
            );
            actions.getWorkspaceBackupOverview.mockRejectedValue(new Error('offline'));

            await pass(5_000);

            expect(result.current.overview).toEqual(anOverview({ isOwner: false, available }));
            expect(result.current.finished).toBeNull();
            expect(actions.getWorkspaceBackupOverview).toHaveBeenCalledTimes(1);
            await pass(60_000);
            expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(1);
        },
    );

    it('ignores a delayed progress response after a newer poll confirms ownership loss', async () => {
        const { result } = await openPage();
        const pending = Promise.withResolvers();
        const refused = anOverview({ isOwner: false });
        actions.getCurrentWorkspaceBackup
            .mockReturnValueOnce(pending.promise)
            .mockResolvedValue(answer(refused));
        actions.getWorkspaceBackupOverview.mockResolvedValue(answer(refused));

        await pass(5_000);
        await resumeTab();
        expect(result.current.overview).toEqual(refused);

        await act(async () => {
            pending.resolve(answer(anOverview({ backup: running })));
            await pending.promise;
        });

        expect(result.current.overview).toEqual(refused);
        await pass(60_000);
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(2);
    });

    it('ignores a late history refresh and its completion message after ownership loss', async () => {
        const { result } = await openPage();
        const pending = Promise.withResolvers();
        const refused = anOverview({ isOwner: false });
        actions.getCurrentWorkspaceBackup
            .mockResolvedValueOnce(answer(anOverview()))
            .mockResolvedValue(answer(refused));
        actions.getWorkspaceBackupOverview
            .mockReturnValueOnce(pending.promise)
            .mockResolvedValue(answer(refused));

        await pass(5_000);
        expect(actions.getWorkspaceBackupOverview).toHaveBeenCalledTimes(2);
        await resumeTab();
        expect(result.current.overview).toEqual(refused);

        await act(async () => {
            pending.resolve(answer(anOverview({ history: [ended] })));
            await pending.promise;
        });

        expect(result.current.overview).toEqual(refused);
        expect(result.current.finished).toBeNull();
    });

    it.each(['cancel', 'deleteFile'] as const)(
        'discards the pending %s reload after a poll confirms ownership loss',
        async (operation) => {
            const ready = aBackup();
            actions.getWorkspaceBackupOverview.mockResolvedValueOnce(
                answer(anOverview({ backup: running, history: [running, ready] })),
            );
            const { result } = await openPage();
            const pending = Promise.withResolvers();
            const refused = anOverview({ isOwner: false });
            actions.cancelWorkspaceBackup.mockResolvedValue(answer(null));
            actions.deleteWorkspaceBackupFile.mockResolvedValue(answer(null));
            actions.getWorkspaceBackupOverview.mockReturnValueOnce(pending.promise);
            actions.getCurrentWorkspaceBackup.mockResolvedValue(answer(refused));

            const mutation = result.current[operation](
                operation === 'cancel' ? running.id : ready.id,
            );
            await pass(0);
            expect(actions.getWorkspaceBackupOverview).toHaveBeenCalledTimes(2);
            await pass(5_000);
            expect(result.current.overview).toEqual(refused);

            await act(async () => {
                pending.resolve(answer(anOverview({ history: [ready] })));
                await mutation;
            });

            expect(result.current.overview).toEqual(refused);
            expect(result.current.finished).toBeNull();
        },
    );

    it('ignores a delayed first load after Strict Mode remount and ownership loss', async () => {
        const initial = Promise.withResolvers();
        actions.getWorkspaceBackupOverview.mockReturnValueOnce(initial.promise);
        const { result } = renderHook(() => useWorkspaceBackup(), { reactStrictMode: true });
        await pass(0);
        expect(actions.getWorkspaceBackupOverview).toHaveBeenCalledTimes(2);
        expect(result.current.overview?.backup?.id).toBe(running.id);

        const refused = anOverview({ isOwner: false });
        actions.getCurrentWorkspaceBackup.mockResolvedValue(answer(refused));
        await pass(5_000);
        expect(result.current.overview).toEqual(refused);
        await act(async () => {
            initial.resolve(answer(anOverview({ backup: running })));
            await initial.promise;
        });

        expect(result.current.overview).toEqual(refused);
    });

    it('accepts a confirmed ownership loss when the overlapping newer poll fails', async () => {
        const { result } = await openPage();
        const pending = Promise.withResolvers();
        const refused = anOverview({ isOwner: false });
        actions.getCurrentWorkspaceBackup
            .mockReturnValueOnce(pending.promise)
            .mockRejectedValueOnce(new Error('offline'));

        await pass(5_000);
        await resumeTab();
        expect(result.current.overview?.backup?.id).toBe(running.id);
        await act(async () => {
            pending.resolve(answer(refused));
            await pending.promise;
        });

        expect(result.current.overview).toEqual(refused);
        await pass(60_000);
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(2);
    });

    it('keeps showing the progress when one answer is missing', async () => {
        const { result } = await openPage();
        actions.getCurrentWorkspaceBackup.mockRejectedValueOnce(new Error('offline'));

        await pass(5_000);
        expect(result.current.overview?.backup?.id).toBe(running.id);

        await pass(5_000);
        expect(actions.getCurrentWorkspaceBackup).toHaveBeenCalledTimes(2);
    });
});

describe('downloading a backup', () => {
    afterEach(() => vi.restoreAllMocks());

    it('hands the link to the browser with the workspace of the page', async () => {
        actions.getWorkspaceBackupOverview.mockResolvedValue(
            answer(anOverview({ history: [ended] })),
        );
        const url = '/api/account/backups/backup-2/download?token=abc';
        const link = answer({ url, expiresAt: '2026-12-20T10:15:00.000Z' });
        actions.getWorkspaceBackupDownloadLink.mockResolvedValue(link);
        const clicked: string[] = [];
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(
            this: HTMLAnchorElement,
        ) {
            clicked.push(this.getAttribute('href') ?? '');
        });
        const { result } = renderHook(() => useWorkspaceBackup());

        await act(() => result.current.download('backup-2'));

        expect(clicked).toHaveLength(1);
        const target = new URL(clicked[0], 'http://web.example');
        expect(target.pathname).toBe('/api/account/backups/backup-2/download');
        expect(target.searchParams.get('token')).toBe('abc');
        expect(target.searchParams.get('scope')).toBe('org:acme');
    });
});
