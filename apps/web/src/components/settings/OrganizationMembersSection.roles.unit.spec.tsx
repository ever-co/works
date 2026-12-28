import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgMember } from '@/lib/api/org-members';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { OrganizationMembersSection } from './OrganizationMembersSection';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    changeRole: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/org-members', () => ({
    listOrgMembersAction: mocks.list,
    changeOrgMemberRoleAction: mocks.changeRole,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('sonner', () => ({
    toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

const ADMIN_RIGHTS = /create integration keys for this organization/;

function person(id: string, facts: Partial<OrgMember> = {}): OrgMember {
    return {
        id: `row-${id}`,
        userId: id,
        username: id,
        email: `${id}@example.com`,
        role: 'member',
        invitedById: null,
        joinedAt: '2026-05-01T09:00:00.000Z',
        isSelf: false,
        isOwner: false,
        ...facts,
    };
}

async function drawFor(viewer: 'marie' | 'tom'): Promise<HTMLElement[]> {
    const members = [
        person('marie', { role: 'owner', isOwner: true, isSelf: viewer === 'marie' }),
        person('tom', { isSelf: viewer === 'tom' }),
        person('ana', { role: 'admin' }),
    ];
    mocks.list.mockResolvedValue({ members, invitations: [] });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <OrganizationMembersSection organizationId="org-1" />
        </NextIntlClientProvider>,
    );
    const list = await screen.findByTestId('org-members-list');
    return within(list).getAllByRole('listitem');
}

async function makeTomAdmin(): Promise<void> {
    const user = userEvent.setup();
    await user.click(screen.getByTestId('org-member-role-tom'));
    await user.click(await screen.findByRole('option', { name: 'Admin' }));
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('Roles of the members of an Organization', () => {
    it('gives the workspace owner a choice for everybody but themselves', async () => {
        const [marie, tom, ana] = await drawFor('marie');

        expect(within(marie).getByText('Owner')).toBeInTheDocument();
        expect(within(marie).queryByRole('button')).not.toBeInTheDocument();
        expect(within(tom).getByTestId('org-member-role-tom')).toHaveTextContent('Member');
        expect(within(ana).getByTestId('org-member-role-ana')).toHaveTextContent('Admin');
        expect(screen.getByText(ADMIN_RIGHTS)).toBeInTheDocument();
    });

    it('shows roles without a choice to anybody else', async () => {
        const [, tom, ana] = await drawFor('tom');

        expect(within(tom).getByText('Member')).toBeInTheDocument();
        expect(within(tom).getByText('You')).toBeInTheDocument();
        expect(within(ana).getByText('Admin')).toBeInTheDocument();
        expect(screen.queryByTestId('org-member-role-tom')).not.toBeInTheDocument();
        expect(screen.queryByTestId('org-member-role-ana')).not.toBeInTheDocument();
    });

    it('saves the new role and keeps it on the row', async () => {
        mocks.changeRole.mockResolvedValue({ status: 'saved', role: 'admin' });
        await drawFor('marie');

        await makeTomAdmin();

        await waitFor(() =>
            expect(mocks.toastSuccess).toHaveBeenCalledWith('The role of tom is now “Admin”.'),
        );
        expect(mocks.changeRole).toHaveBeenCalledWith('org-1', 'tom', 'admin');
        expect(screen.getByTestId('org-member-role-tom')).toHaveTextContent('Admin');
    });

    it('puts the old role back and says why after a refusal', async () => {
        mocks.changeRole.mockResolvedValue({ status: 'error', code: 'roleForbidden' });
        await drawFor('marie');

        await makeTomAdmin();

        await waitFor(() =>
            expect(mocks.toastError).toHaveBeenCalledWith(
                'Only the owner of the workspace can change roles. Ask them to do it.',
            ),
        );
        expect(screen.getByTestId('org-member-role-tom')).toHaveTextContent('Member');
    });
});
