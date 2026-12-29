import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages, localeNames } from '@/lib/__tests__/locale-messages';
import { OrganizationMembersSection } from './OrganizationMembersSection';

const mocks = vi.hoisted(() => ({ list: vi.fn(), invite: vi.fn() }));

vi.mock('@/app/actions/dashboard/org-members', () => ({
    listOrgMembersAction: mocks.list,
    inviteToOrganizationAction: mocks.invite,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const NOBODY = { members: [], invitations: [] };
const inviteButton = () => screen.getByTestId('org-invite-submit');
const spinner = () => inviteButton().querySelector('.animate-spin');

function draw() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <OrganizationMembersSection organizationId="org-1" />
        </NextIntlClientProvider>,
    );
}

describe('inviting somebody to an Organization', () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(cleanup);

    it('does not look like sending while the list of members loads', async () => {
        const list = Promise.withResolvers<typeof NOBODY>();
        mocks.list.mockReturnValue(list.promise);
        draw();

        expect(screen.getByText('Loading…')).toBeInTheDocument();
        expect(spinner()).toBeNull();

        list.resolve(NOBODY);
        await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    });

    it('shows that an invitation is on its way', async () => {
        const invitation = Promise.withResolvers<{ status: 'sent' }>();
        mocks.list.mockResolvedValue(NOBODY);
        mocks.invite.mockReturnValue(invitation.promise);
        draw();
        await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());

        const address = { target: { value: 'nina@example.com' } };
        fireEvent.change(screen.getByLabelText('Email address'), address);
        fireEvent.click(inviteButton());

        await waitFor(() => expect(spinner()).not.toBeNull());
        expect(mocks.invite).toHaveBeenCalledWith('org-1', 'nina@example.com');

        invitation.resolve({ status: 'sent' });
        await waitFor(() => expect(spinner()).toBeNull());
    });

    it.each(localeNames())('has two different headings in %s', (locale) => {
        const texts = localeMessages(locale).organizations.settings.members;
        expect(texts.membersHeading).not.toBe(texts.title);
    });
});
