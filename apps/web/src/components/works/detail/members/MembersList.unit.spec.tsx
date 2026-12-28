// The Work's owner row names the role the owner holds: after an owner claim that is
// the claimant, while whoever created the Work stays on as a Manager.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import type { Work, WorkMember, WorkOwner } from '@/lib/api';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { MembersList } from './MembersList';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/dashboard/members', () => ({
    updateMemberRole: vi.fn(),
    removeMember: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(cleanup);

const OWNER: WorkOwner = { id: 'user-2', username: 'sam', email: 'sam@example.com' };
const WORK = { id: 'work-1', userRole: 'owner' } as unknown as Work;

function renderIn(locale: string, members: WorkMember[] = [], owner = OWNER) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <MembersList
                work={WORK}
                members={members}
                owner={owner}
                onMemberRemoved={vi.fn()}
                onMemberUpdated={vi.fn()}
            />
        </NextIntlClientProvider>,
    );
}

describe('MembersList owner row', () => {
    it('labels the owner as Owner', () => {
        renderIn('en');

        expect(screen.getByText('sam')).toBeInTheDocument();
        expect(screen.getByText('Owner')).toBeInTheDocument();
        expect(screen.queryByText('Creator')).not.toBeInTheDocument();
    });

    it('labels the owner in the page language', () => {
        renderIn('de');

        expect(screen.getByText('Eigentümer')).toBeInTheDocument();
    });

    it('never cuts the name or the address of the owner', () => {
        const username = 'maximiliane-von-hohenberg-lindau';
        const email = `${username}@example.com`;
        renderIn('de', [], { ...OWNER, username, email });

        expect(screen.getByText(username)).not.toHaveClass('truncate');
        expect(screen.getByText(email)).not.toHaveClass('truncate');
        expect(screen.getByText('Eigentümer')).toHaveClass('shrink-0');
    });
});

describe('MembersList member row', () => {
    const LONG_NAME = 'maximiliane-von-hohenberg-lindau';
    const VIEWER = {
        id: 'member-1',
        userId: 'user-3',
        username: LONG_NAME,
        email: `${LONG_NAME}@example.com`,
        role: 'viewer',
    } as unknown as WorkMember;

    it('leaves the whole line to the name on a phone, the role stands below it', () => {
        renderIn('en', [VIEWER]);

        const name = screen.getByText(LONG_NAME);
        const controls = screen.getByRole('button', { name: /Viewer/ }).closest('.basis-full');
        expect(controls).not.toBeNull();
        expect(controls).not.toContainElement(name);
        expect(controls?.parentElement).toHaveClass('flex-wrap');
        expect(name).not.toHaveClass('truncate');
    });
});
