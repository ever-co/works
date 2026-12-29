import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import type { OrganizationSendPolicyView } from '@/lib/organization-email-policy';

const { loadMock, saveMock, listMock } = vi.hoisted(() => ({
    loadMock: vi.fn(),
    saveMock: vi.fn(),
    listMock: vi.fn(),
}));

vi.mock('@/app/actions/settings/organization-agent-email', () => ({
    loadOrganizationSendPolicyAction: loadMock,
    saveOrganizationSendPolicyAction: saveMock,
    listOrganizationAgentMailAction: listMock,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

import { OrganizationAgentEmailSection } from './OrganizationAgentEmailSection';

function view(overrides: Partial<OrganizationSendPolicyView> = {}): OrganizationSendPolicyView {
    return {
        organizationId: 'org-1',
        policy: { caps: { inboxDailySends: 0 } },
        platform: {
            enforced: true,
            defaultMode: 'auto-send',
            configuredCaps: { inboxBurstSends: 10, workspaceDailySends: 1500 },
        },
        canManage: true,
        ...overrides,
    };
}

function renderSection() {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <OrganizationAgentEmailSection organizationSlug="acme" />
        </NextIntlClientProvider>,
    );
}

const limitField = (field: string) => screen.findByTestId(`email-cap-${field}`);
const saveButton = () => screen.getByTestId('organization-send-policy-save');

describe('OrganizationAgentEmailSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        loadMock.mockResolvedValue({ ok: true, view: view() });
        listMock.mockResolvedValue({ ok: true, agents: [] });
    });

    it('shows what the platform sets in an empty field and says that 0 is no limit', async () => {
        renderSection();

        const perMinute = await limitField('inboxBurstSends');
        expect(perMinute.getAttribute('placeholder')).toBe('Platform: 10');
        const together = await limitField('workspaceDailySends');
        expect(together.getAttribute('placeholder')).toBe('Platform: 1,500');
        const perMessage = await limitField('recipientsPerMessage');
        expect(perMessage.getAttribute('placeholder')).toBe('Platform: no limit');
        const perDay = await limitField('inboxDailySends');
        expect(within(perDay.closest('label') as HTMLElement).getByText('No limit')).toBeTruthy();
        expect(screen.getByLabelText('As set by the platform: Auto-send')).toHaveProperty(
            'checked',
            true,
        );
        expect(loadMock).toHaveBeenCalledWith('acme');
    });

    it('holds every e-mail and limits all Agents together, sending only what changed', async () => {
        saveMock.mockResolvedValue({
            ok: true,
            view: view({
                policy: {
                    defaultMode: 'draft-review',
                    caps: { inboxDailySends: 0, workspaceDailySends: 200 },
                },
            }),
        });
        renderSection();

        fireEvent.change(await limitField('workspaceDailySends'), { target: { value: '200' } });
        fireEvent.click(screen.getByLabelText(/^Draft for review/));
        fireEvent.click(saveButton());

        await screen.findByText('Sending policy saved');
        expect(saveMock).toHaveBeenCalledWith('acme', {
            defaultMode: 'draft-review',
            caps: { workspaceDailySends: 200 },
        });
        expect(saveButton()).toHaveProperty('disabled', true);
    });

    it('asks before Agents may send without approval', async () => {
        renderSection();

        fireEvent.click(await screen.findByLabelText(/^Auto-send: agents send/));

        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(saveButton()).toHaveProperty('disabled', true);
        fireEvent.click(screen.getByText('Turn it off'));
        expect(saveButton()).toHaveProperty('disabled', false);
    });

    it.each([
        [{ ok: false, error: 'failed', message: null }, /could not be saved/],
        [{ ok: false, error: 'failed', message: 'No answer came.' }, 'No answer came.'],
        [{ ok: false, error: 'forbidden' }, /Only an administrator .* Nothing was saved/],
    ])('keeps what was typed when the save fails: %o', async (result, text) => {
        saveMock.mockResolvedValue(result);
        renderSection();

        fireEvent.change(await limitField('inboxBurstSends'), { target: { value: '7' } });
        fireEvent.click(saveButton());

        expect(await screen.findByText(text)).toBeTruthy();
        expect(await limitField('inboxBurstSends')).toHaveProperty('value', '7');
        expect(saveButton()).toHaveProperty('disabled', false);
    });

    it('takes the old error away while it saves again', async () => {
        saveMock.mockResolvedValueOnce({ ok: false, error: 'failed', message: null });
        saveMock.mockReturnValueOnce(new Promise(() => {}));
        renderSection();
        fireEvent.change(await limitField('inboxBurstSends'), { target: { value: '7' } });
        fireEvent.click(saveButton());
        await screen.findByText(/could not be saved/);

        fireEvent.click(saveButton());

        await waitFor(() => expect(screen.queryByText(/could not be saved/)).toBeNull());
        expect(saveMock).toHaveBeenCalledTimes(2);
    });

    it('shows the rules without a way to change them to a member who is no admin', async () => {
        loadMock.mockResolvedValue({ ok: true, view: view({ canManage: false }) });
        renderSection();

        expect(await screen.findByTestId('organization-send-policy-read-only')).toBeTruthy();
        expect(await limitField('inboxDailySends')).toHaveProperty('disabled', true);
        expect(screen.queryByTestId('organization-send-policy-save')).toBeNull();
    });

    it('says that a read failed and reads again', async () => {
        loadMock.mockResolvedValueOnce({ ok: false });
        renderSection();

        const failed = await screen.findByTestId('organization-send-policy-failed');
        fireEvent.click(within(failed).getByText('Try again'));

        expect(await limitField('inboxDailySends')).toBeTruthy();
        expect(loadMock).toHaveBeenCalledTimes(2);
    });

    it('lists the Agents with a link into this organization and the rule of each', async () => {
        listMock.mockResolvedValue({
            ok: true,
            agents: [
                { id: 'a', name: 'Nova', ownMode: null, hasOwnLimits: false },
                { id: 'b', name: 'Orion', ownMode: 'auto-send', hasOwnLimits: true },
            ],
        });
        renderSection();

        const list = await screen.findByTestId('organization-agent-mail-list');
        const [nova, orion] = within(list).getAllByRole('listitem');
        expect(nova.textContent).toBe('NovaFollows these rules');
        expect(orion.textContent).toBe('OrionOwn approval setting: Auto-send. Own limits.');
        expect(within(nova).getByRole('link').getAttribute('href')).toBe(
            '/org/acme/agents/a/inbox',
        );
        await waitFor(() => expect(listMock).toHaveBeenCalledWith('acme'));
    });
});
