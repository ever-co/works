import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublishedBoardDto, SharedViewSettingsDto } from '@ever-works/contracts/api';
import messages from '../../../messages/en.json';

const actions = vi.hoisted(() => ({
    getSharedView: vi.fn(),
    previewSharedView: vi.fn(),
    createSharedView: vi.fn(),
    updateSharedView: vi.fn(),
    regenerateSharedViewLink: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('@/app/actions/shared-view', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => router }));

import { SharingSettings } from './SharingSettings';

const ORGANIZATION = { id: 'org-1', slug: 'northwind', displayName: 'Northwind Studio' };

const NEVER_ON: SharedViewSettingsDto = {
    exists: false,
    canManage: true,
    status: null,
    sections: { board: true, knowledge: false },
    knowledgeClasses: [],
    searchIndexable: false,
    viewCount: 0,
    lastViewedAt: null,
    tokenRotatedAt: null,
    rotationCount: 0,
    createdAt: null,
    link: null,
    linkUnreadable: false,
};

const ON: SharedViewSettingsDto = {
    ...NEVER_ON,
    exists: true,
    status: 'active',
    viewCount: 41,
    rotationCount: 2,
    createdAt: '2026-09-01T09:00:00.000Z',
    tokenRotatedAt: '2026-09-02T09:00:00.000Z',
    link: { token: 'first-token' },
};

const BOARD: PublishedBoardDto = {
    workspaceName: 'Northwind Studio',
    sections: { board: true, knowledge: false },
    columns: [
        {
            key: 'backlog',
            cards: [
                {
                    title: 'Pick a supplier',
                    column: 'backlog',
                    priority: 'p2',
                    labels: [],
                    lastProgressAt: '2026-09-14T11:00:00.000Z',
                    stale: false,
                    agent: null,
                },
            ],
            moreCount: 0,
        },
    ],
    agents: [],
    recent: [],
    generatedAt: '2026-09-14T12:00:00.000Z',
};

function openPage(settings: SharedViewSettingsDto | null) {
    return render(
        <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
            <SharingSettings
                organizations={[ORGANIZATION]}
                organizationId={ORGANIZATION.id}
                settings={settings}
                publicOrigin="https://app.example.com"
            />
        </NextIntlClientProvider>,
    );
}

function press(name: string, inside: HTMLElement = document.body) {
    fireEvent.click(within(inside).getByRole('button', { name }));
}

async function confirm() {
    await act(async () => {
        fireEvent.click(await screen.findByTestId('sharing-confirm'));
    });
}

/** The `z-…` layer of the pinned row an element is in. */
function pinnedLayerOf(element: HTMLElement): number {
    const row = element.closest('.sticky');
    const layer = row?.className.match(/(?:^| )z-(\d+)/)?.[1];
    return Number(layer);
}

function expectNoChangeYet() {
    expect(actions.createSharedView).not.toHaveBeenCalled();
    expect(actions.updateSharedView).not.toHaveBeenCalled();
    expect(actions.regenerateSharedViewLink).not.toHaveBeenCalled();
}

describe('Settings, Sharing', () => {
    beforeEach(() => vi.clearAllMocks());

    it('says what becomes public before it turns sharing on, then shows the link', async () => {
        actions.createSharedView.mockResolvedValue({ success: true, data: ON });
        openPage(NEVER_ON);

        press('Turn on sharing');
        const dialog = await screen.findByRole('dialog', { name: 'Turn on sharing?' });
        expect(dialog).toHaveTextContent('Anyone with the link can read the titles');
        expectNoChangeYet();

        await confirm();

        expect(actions.createSharedView).toHaveBeenCalledWith('org-1');
        expect(screen.getByLabelText('Share link')).toHaveValue(
            'https://app.example.com/share/first-token',
        );
        expect(screen.getByText('Opened 41 times')).toBeInTheDocument();
    });

    it.each([
        ['Regenerate link', () => press('Regenerate link')],
        ['Turn off sharing', () => press('Turn off sharing')],
        ['Allowed', () => fireEvent.click(screen.getByRole('radio', { name: /^Allowed/ }))],
    ])('asks before "%s"', async (_name, choose) => {
        openPage(ON);

        choose();

        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        expectNoChangeYet();
    });

    it('shows the new link once the old one is replaced', async () => {
        const replaced = { ...ON, rotationCount: 3, link: { token: 'second-token' } };
        actions.regenerateSharedViewLink.mockResolvedValue({ success: true, data: replaced });
        openPage(ON);

        press('Regenerate link');
        await confirm();

        expect(actions.regenerateSharedViewLink).toHaveBeenCalledWith('org-1', 2);
        expect(screen.getByLabelText('Share link')).toHaveValue(
            'https://app.example.com/share/second-token',
        );
    });

    it('lets a member read whether the workspace is shared, and nothing more', () => {
        openPage({ ...ON, canManage: false, link: null });

        expect(
            screen.getByText('Only the workspace owner can change sharing.'),
        ).toBeInTheDocument();
        expect(screen.getByText('Sharing is on.')).toBeInTheDocument();
        expect(screen.queryByLabelText('Share link')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows the owner the board a visitor would see, before sharing is on', async () => {
        actions.previewSharedView.mockResolvedValue({ success: true, data: BOARD });
        openPage(NEVER_ON);

        press('Preview as a visitor');

        const preview = await screen.findByRole('dialog', { name: /Sharing is off\./ });
        expect(await within(preview).findByText('Pick a supplier')).toBeInTheDocument();
        press('Close', preview);
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expectNoChangeYet();
    });

    it('keeps Close above the column names that also stay in view on a phone', async () => {
        actions.previewSharedView.mockResolvedValue({ success: true, data: BOARD });
        openPage(NEVER_ON);
        press('Preview as a visitor');

        const preview = await screen.findByRole('dialog', { name: /Sharing is off\./ });
        const columnName = await within(preview).findByRole('heading', { name: 'Backlog' });
        const close = within(preview).getByRole('button', { name: 'Close' });

        expect(pinnedLayerOf(close)).toBeGreaterThan(pinnedLayerOf(columnName));
    });

    it('offers to try again when the settings could not be read', async () => {
        actions.getSharedView.mockResolvedValue({ success: true, data: NEVER_ON });
        openPage(null);

        expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
        await act(async () => press('Try again'));

        expect(await screen.findByRole('heading', { name: 'Sharing is off' })).toBeInTheDocument();
    });
});
