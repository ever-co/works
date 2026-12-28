import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { WorkspaceBackupOverview } from '@/lib/api/workspace-backup.types';
import {
    aBackup,
    aRunningBackup,
    anOverview,
    completeSummary,
} from './__tests__/workspace-backup.test-data';

const actions = vi.hoisted(() => ({
    getWorkspaceBackupOverview: vi.fn(),
    getCurrentWorkspaceBackup: vi.fn(),
    createWorkspaceBackup: vi.fn(),
    cancelWorkspaceBackup: vi.fn(),
    deleteWorkspaceBackupFile: vi.fn(),
    getWorkspaceBackupDownloadLink: vi.fn(),
}));
vi.mock('@/app/actions/workspace-backup', () => actions);
vi.mock('next/navigation', () => ({ usePathname: () => '/settings/data' }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, usePathname: () => '/settings/data' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { WorkspaceBackupCard } from './WorkspaceBackupCard';

const FAR_AWAY = '2099-01-01T10:00:00.000Z';

function renderCard(locale = 'en') {
    return render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <WorkspaceBackupCard />
        </NextIntlClientProvider>,
    );
}

function openCard(overview: Partial<WorkspaceBackupOverview>, locale?: string) {
    const data = anOverview(overview);
    actions.getWorkspaceBackupOverview.mockResolvedValue({ success: true, data });
    return renderCard(locale);
}

const button = (name: string) => screen.findByRole('button', { name });

beforeEach(() => {
    vi.clearAllMocks();
});

describe('starting a workspace backup', () => {
    it('offers no backup before it knows whether there may be one', () => {
        actions.getWorkspaceBackupOverview.mockReturnValue(new Promise(() => {}));
        renderCard();

        expect(screen.queryByRole('button', { name: 'Create backup' })).toBeNull();
    });

    it('starts one with the usual history and shows its progress', async () => {
        openCard({});
        const running = aRunningBackup();
        actions.createWorkspaceBackup.mockResolvedValue({
            success: true,
            data: { kind: 'started', backup: running },
        });

        fireEvent.click(await button('Create backup'));

        await button('Cancel');
        expect(actions.createWorkspaceBackup).toHaveBeenCalledWith({ includeFullHistory: false });
        expect(screen.getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Create backup' })).toBeNull();
    });

    it('includes the full history once the person asks for it', async () => {
        openCard({});
        actions.createWorkspaceBackup.mockResolvedValue({ success: false, code: null });

        fireEvent.click(await button('Options'));
        fireEvent.click(screen.getByRole('checkbox'));
        fireEvent.click(await button('Create backup'));

        await waitFor(() =>
            expect(actions.createWorkspaceBackup).toHaveBeenCalledWith({
                includeFullHistory: true,
            }),
        );
    });

    it('says when the next one may be made once the daily limit is reached', async () => {
        openCard({});
        actions.createWorkspaceBackup.mockResolvedValue({
            success: true,
            data: { kind: 'rate_limited', retryAt: FAR_AWAY, limit: 3 },
        });

        fireEvent.click(await button('Create backup'));

        expect(await screen.findByText(/^Backups per day: 3\. You can create/)).toBeTruthy();
        const create = await button('Create backup');
        expect(create.hasAttribute('disabled')).toBe(true);
    });

    it('tells a member who does not own the workspace why the buttons are off', async () => {
        openCard({ isOwner: false });

        const create = await button('Create backup');
        expect(create.hasAttribute('disabled')).toBe(true);
        expect(
            screen.getByText('Only the workspace owner can create or download a backup.'),
        ).toBeTruthy();
    });

    it('points to the data export where backups cannot be stored', async () => {
        openCard({ available: false });

        expect(await screen.findByText(/no file storage is configured/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Create backup' })).toBeNull();
    });

    it('offers to load the backups again when they did not arrive', async () => {
        actions.getWorkspaceBackupOverview.mockResolvedValueOnce({ success: false, code: null });
        renderCard();
        const retry = await button('Try again');
        const data = anOverview();
        actions.getWorkspaceBackupOverview.mockResolvedValue({ success: true, data });

        fireEvent.click(retry);

        expect(await button('Create backup')).toBeTruthy();
    });
});

describe('a finished workspace backup', () => {
    it('names what could not be written', async () => {
        const summary = completeSummary();
        const domains = summary.domains.map((domain) => {
            if (domain.key !== 'runs') return domain;
            return { ...domain, status: 'failed' as const, error: { code: 'RUNS_01' } };
        });
        const manifestSummary = { ...summary, domains };
        openCard({ history: [aBackup({ status: 'ready_with_gaps', manifestSummary })] });

        expect(
            await screen.findByText('Runs and receipts could not be written (error RUNS_01).'),
        ).toBeTruthy();
        expect(screen.getByText('14 of 15 sections')).toBeTruthy();
    });

    it('lists every section and what is never in a backup', async () => {
        openCard({ history: [aBackup()] });

        fireEvent.click(await button("What's inside"));

        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getAllByRole('row')).toHaveLength(16);
        expect(within(dialog).getByText('Never in a backup')).toBeTruthy();
    });

    it('deletes the file only after the person confirmed it', async () => {
        openCard({ history: [aBackup()] });
        actions.deleteWorkspaceBackupFile.mockResolvedValue({ success: true, data: null });

        fireEvent.click(await button('Delete now'));
        expect(actions.deleteWorkspaceBackupFile).not.toHaveBeenCalled();

        fireEvent.click(await button('Delete backup'));
        await waitFor(() =>
            expect(actions.deleteWorkspaceBackupFile).toHaveBeenCalledWith('backup-1'),
        );
    });

    it('keeps the last file downloadable below a failed attempt', async () => {
        const failed = aBackup({
            id: 'failed',
            status: 'failed',
            failureReason: 'timeout',
            manifestSummary: null,
        });
        openCard({ history: [failed, aBackup()] });

        expect(await screen.findByText(/^That backup took too long/)).toBeTruthy();
        expect(await button('Download')).toBeTruthy();
        expect(await button('Try again')).toBeTruthy();
    });

    it('says that older backups are not listed when the list is cut', async () => {
        const history = ['b1', 'b2', 'b3', 'b4', 'b5'].map((id) => aBackup({ id }));
        openCard({ history, hasOlderHistory: true });

        fireEvent.click(await button('Show all (4)'));

        expect(screen.getByText('Only the newest backups are shown here: 5.')).toBeTruthy();
    });

    it('does not speak of older backups when all of them are listed', async () => {
        openCard({ history: [aBackup(), aBackup({ id: 'old' })] });

        await screen.findByText('Earlier backups');
        expect(screen.queryByText(/^Only the newest backups/)).toBeNull();
    });

    it.each(['de', 'fr', 'ar', 'ja'])('fills every text it shows in %s', async (locale) => {
        const missing = vi.spyOn(console, 'error').mockImplementation(() => {});
        openCard({ history: [aBackup(), aBackup({ id: 'old', status: 'expired' })] }, locale);

        await screen.findByTestId('workspace-backup-latest');
        expect(missing).not.toHaveBeenCalled();
        missing.mockRestore();
    });
});
