import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import type { Work, WorkMember, WorkOwner } from '@/lib/api';
import { WorkMemberRole } from '@/lib/api/enums';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { onWorkGone } from '@/components/works/work-gone';
import { WorkHeader } from '../WorkHeader';
import { MembersList } from './MembersList';

const mocks = vi.hoisted(() => ({
    role: 'viewer',
    push: vi.fn(),
    leaveWork: vi.fn(),
    toastSuccess: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    usePathname: () => '/works/w1',
    useRouter: () => ({ push: mocks.push }),
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/dashboard/members', () => ({
    leaveWork: mocks.leaveWork,
    updateMemberRole: vi.fn(),
    removeMember: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess, error: vi.fn() } }));
vi.mock('@/components/ui/show-datetime', () => ({
    SHORT_DATE: {},
    useDateTimeText: () => () => '1 May 2026',
}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ repoLinks: null }),
    useWorkPermissions: () => ({ role: mocks.role, canEdit: false }),
}));
vi.mock('../WorkAgentsDropdown', () => ({ WorkAgentsDropdown: () => null }));
vi.mock('../WorkPauseControl', () => ({ WorkPauseControl: () => null }));
vi.mock('../../shared/WorkKindBadge', () => ({ WorkKindBadge: () => null }));

const HERBS = {
    id: 'w1',
    name: 'Herbs',
    slug: 'herbs',
    kind: 'default',
    gitProvider: 'github',
    createdAt: '2026-05-01T09:00:00.000Z',
} as unknown as Work;
const MARIE: WorkOwner = { id: 'marie', username: 'marie', email: 'marie@example.com' };

function member(id: string): WorkMember {
    return {
        id: `membership-${id}`,
        userId: id,
        username: id,
        email: `${id}@example.com`,
        role: WorkMemberRole.MANAGER,
        createdAt: '2026-05-02T09:00:00.000Z',
    };
}

function draw(children: ReactNode): void {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {children}
        </NextIntlClientProvider>,
    );
}

async function openHeaderDialog(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup();
    draw(<WorkHeader work={HERBS} />);
    await user.click(screen.getByRole('button', { name: 'More actions for this Work' }));
    await user.click(await screen.findByText('Leave this Work'));
    await screen.findByText('Leave Herbs?');
    return user;
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = 'viewer';
});
afterEach(cleanup);

describe('Leave a Work from its header', () => {
    it.each(['manager', 'editor', 'viewer'])('is offered to a %s', (role) => {
        mocks.role = role;
        draw(<WorkHeader work={HERBS} />);

        expect(
            screen.getByRole('button', { name: 'More actions for this Work' }),
        ).toBeInTheDocument();
    });

    it('is not offered to the owner', () => {
        mocks.role = 'owner';
        draw(<WorkHeader work={HERBS} />);

        expect(
            screen.queryByRole('button', { name: 'More actions for this Work' }),
        ).not.toBeInTheDocument();
    });

    it('asks first, then leaves and opens the list of Works', async () => {
        mocks.leaveWork.mockResolvedValue({ status: 'success' });
        const heardGone = vi.fn();
        const stopHearing = onWorkGone(heardGone);
        const user = await openHeaderDialog();
        expect(mocks.leaveWork).not.toHaveBeenCalled();

        await user.click(screen.getByTestId('confirm-leave-work'));

        await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/works'));
        stopHearing();
        expect(heardGone).toHaveBeenCalledExactlyOnceWith('w1');
        expect(mocks.leaveWork).toHaveBeenCalledWith('w1');
        expect(mocks.toastSuccess).toHaveBeenCalledWith('You left Herbs.');
    });

    it('stays open with the reason after a refusal', async () => {
        const reason = 'You are the Owner of this Work, so you cannot leave it.';
        mocks.leaveWork.mockResolvedValue({ status: 'error', message: reason });
        const user = await openHeaderDialog();

        await user.click(screen.getByTestId('confirm-leave-work'));

        expect(await screen.findByRole('alert')).toHaveTextContent(reason);
        expect(screen.getByText('Leave Herbs?')).toBeInTheDocument();
        expect(mocks.push).not.toHaveBeenCalled();
    });

    it('stays open with a reason when no answer comes', async () => {
        mocks.leaveWork.mockRejectedValue(new Error('Failed to fetch'));
        const user = await openHeaderDialog();

        await user.click(screen.getByTestId('confirm-leave-work'));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'You could not leave this Work. Please try again.',
        );
        expect(mocks.push).not.toHaveBeenCalled();
    });
});

describe('Leave a Work from the Members page', () => {
    it('is on the own row of the signed-in person only', () => {
        const work: Work = { ...HERBS, userRole: WorkMemberRole.MANAGER };
        draw(
            <MembersList
                work={work}
                members={[member('tom'), member('ana')]}
                owner={MARIE}
                currentUserId="tom"
                onMemberRemoved={vi.fn()}
                onMemberUpdated={vi.fn()}
            />,
        );

        const leave = screen.getByRole('button', { name: 'Leave this Work' });
        const ownRow = screen.getByText('tom').closest('.px-4');
        expect(ownRow).toContainElement(leave);
    });
});
