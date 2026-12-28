import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { CommunityPrStatus } from '@/lib/api/community-prs-client';

const { readStatus, checkNow, toast } = vi.hoisted(() => ({
    readStatus: vi.fn(),
    checkNow: vi.fn(),
    toast: { success: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/lib/api/community-prs-client', () => ({
    readCommunityPrStatus: readStatus,
    checkCommunityPrsNow: checkNow,
}));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('sonner', () => ({ toast }));

import { CommunityPrStatusPanel } from './CommunityPrStatusPanel';

function status(overrides: Partial<CommunityPrStatus> = {}): CommunityPrStatus {
    return {
        repository: 'acme/tools',
        lastCheckedAt: '2026-05-08T12:00:00.000Z',
        totalItemsAdded: 12,
        problem: null,
        isApplyingOn: true,
        ...overrides,
    };
}

function renderPanel(props: { isPaused?: boolean; canCheck?: boolean } = {}) {
    const { isPaused = false, canCheck = true } = props;
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <CommunityPrStatusPanel workId="work-1" isPaused={isPaused} canCheck={canCheck} />
        </NextIntlClientProvider>,
    );
}

const checkButton = () => screen.queryByRole('button', { name: 'Check now' });

describe('CommunityPrStatusPanel', () => {
    beforeEach(() => vi.resetAllMocks());

    it('says that nothing was checked yet, and what this installation does not do', async () => {
        readStatus.mockResolvedValue(
            status({ lastCheckedAt: null, totalItemsAdded: 0, isApplyingOn: false }),
        );
        renderPanel();

        expect(await screen.findByText(/^Not checked yet/)).toBeInTheDocument();
        expect(screen.getByText('acme/tools')).toBeInTheDocument();
        expect(screen.getByText(/turned off on this installation/)).toBeInTheDocument();
        expect(checkButton()).not.toBeInTheDocument();
    });

    it('checks now and shows the new state', async () => {
        readStatus.mockResolvedValueOnce(status());
        readStatus.mockResolvedValueOnce(
            status({ lastCheckedAt: '2026-05-08T13:00:00.000Z', totalItemsAdded: 14 }),
        );
        checkNow.mockResolvedValue(2);
        renderPanel();
        await screen.findByText('12');

        fireEvent.click(checkButton()!);

        expect(await screen.findByText('14')).toBeInTheDocument();
        expect(checkNow).toHaveBeenCalledWith('work-1');
        expect(toast.success).toHaveBeenCalledWith('2 items added');
    });

    it('does not claim a check that did not take place', async () => {
        readStatus.mockResolvedValue(status());
        checkNow.mockResolvedValue(0);
        renderPanel();
        await screen.findByText('12');

        fireEvent.click(checkButton()!);

        await waitFor(() => expect(toast.warning).toHaveBeenCalled());
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('does not say that nothing was new when the answer of the check was lost', async () => {
        readStatus.mockResolvedValueOnce(status());
        readStatus.mockResolvedValueOnce(status({ lastCheckedAt: '2026-05-08T13:00:00.000Z' }));
        checkNow.mockResolvedValue(null);
        renderPanel();
        await screen.findByText('12');

        fireEvent.click(checkButton()!);

        await waitFor(() => expect(toast.warning).toHaveBeenCalled());
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('explains what stopped the last check', async () => {
        readStatus.mockResolvedValue(
            status({ problem: { reason: 'git_connection', message: null } }),
        );
        renderPanel({ canCheck: false });

        expect(await screen.findByRole('alert')).toHaveTextContent(/Connect|connects it again/);
        expect(checkButton()).not.toBeInTheDocument();
    });

    it('offers to try again when the state cannot be read', async () => {
        readStatus.mockResolvedValueOnce(null);
        readStatus.mockResolvedValueOnce(status());
        renderPanel();

        fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

        expect(await screen.findByText('acme/tools')).toBeInTheDocument();
    });
});
