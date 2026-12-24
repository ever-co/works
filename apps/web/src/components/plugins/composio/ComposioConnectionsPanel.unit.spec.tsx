import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { ComposioConnectedAccount } from '@/lib/api/plugins-capabilities/composio';

const { initiateComposioConnection, listComposioConnectedAccounts, listComposioToolkits } =
    vi.hoisted(() => ({
        initiateComposioConnection: vi.fn(),
        listComposioConnectedAccounts: vi.fn(),
        listComposioToolkits: vi.fn(),
    }));

vi.mock('@/app/actions/plugins', () => ({
    initiateComposioConnection,
    listComposioConnectedAccounts,
    listComposioToolkits,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { ComposioConnectionsPanel } from './ComposioConnectionsPanel';

const ACTIVE_GITHUB: ComposioConnectedAccount = {
    id: 'ca_existing',
    status: 'ACTIVE',
    toolkitSlug: 'github',
    userId: 'user-1',
};

function showToolkits(accounts: ComposioConnectedAccount[]) {
    listComposioToolkits.mockResolvedValue({
        success: true,
        data: [{ slug: 'github', name: 'GitHub' }],
    });
    listComposioConnectedAccounts.mockResolvedValue({ success: true, data: accounts });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <ComposioConnectionsPanel />
        </NextIntlClientProvider>,
    );
}

async function connectWith(buttonName: string) {
    const authConfig = await screen.findByLabelText('authConfigId for github');
    fireEvent.change(authConfig, { target: { value: 'ac_github' } });
    fireEvent.click(screen.getByRole('button', { name: buttonName }));
}

beforeEach(() => {
    initiateComposioConnection.mockResolvedValue({
        success: true,
        data: {
            redirectUrl: 'https://connect.example.com/link/lt_1',
            connectedAccountId: 'ca_new',
        },
    });
    vi.spyOn(window, 'open').mockReturnValue(null);
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
});

describe('ComposioConnectionsPanel', () => {
    it('asks for a connection next to the active one when the user reconnects', async () => {
        showToolkits([ACTIVE_GITHUB]);

        await connectWith('Reconnect');

        await vi.waitFor(() => expect(initiateComposioConnection).toHaveBeenCalledTimes(1));
        expect(initiateComposioConnection).toHaveBeenCalledWith({
            toolkitSlug: 'github',
            authConfigId: 'ac_github',
            allowMultiple: true,
        });
    });

    it('keeps waiting after Reconnect until the new connection is active', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        showToolkits([ACTIVE_GITHUB]);
        const startedGithub = { id: 'ca_new', status: 'INITIATED', toolkitSlug: 'github' };

        await connectWith('Reconnect');
        await vi.waitFor(() => expect(window.open).toHaveBeenCalledTimes(1));
        listComposioConnectedAccounts.mockResolvedValue({
            success: true,
            data: [ACTIVE_GITHUB, startedGithub],
        });
        await vi.advanceTimersByTimeAsync(2000);

        expect(screen.getByRole('button', { name: 'Waiting…' })).toBeDisabled();

        listComposioConnectedAccounts.mockResolvedValue({
            success: true,
            data: [ACTIVE_GITHUB, { ...startedGithub, status: 'ACTIVE' }],
        });
        await vi.advanceTimersByTimeAsync(2000);

        await vi.waitFor(() =>
            expect(screen.getByRole('button', { name: 'Reconnect' })).toBeEnabled(),
        );
        vi.useRealTimers();
    });

    it('connects a toolkit with no active connection without asking for a second one', async () => {
        showToolkits([]);

        await connectWith('Connect');

        await vi.waitFor(() => expect(initiateComposioConnection).toHaveBeenCalledTimes(1));
        expect(initiateComposioConnection).toHaveBeenCalledWith({
            toolkitSlug: 'github',
            authConfigId: 'ac_github',
        });
    });
});
