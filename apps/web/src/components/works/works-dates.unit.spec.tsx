import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { WorkInvitation } from '@/lib/api/invitations';
import type { FeedDegradedReason, FeedEntry } from '@/lib/api/works/activity-feed.types';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { DegradedBanner } from './detail/activity/DegradedBanner';
import { FeedRow } from './detail/activity/FeedRow';
import { PendingInvitationsSection } from './detail/members/PendingInvitationsSection';
import { formatNextSync } from './app/AppUpstreamCard';
import { WorkErrorPopup } from './WorkErrorPopup';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/invitations', () => ({ revokeInvitation: vi.fn() }));
vi.mock('@/app/actions/dashboard/works', () => ({}));

const TWO_HOURS_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

const ENTRY = {
    id: 'entry-1',
    source: 'directory-site',
    type: 'user_registered',
    category: 'users',
    timestamp: TWO_HOURS_AGO,
    summary: 'New user registered',
    actor: null,
    target: { id: 'user-1', type: 'user', name: 'Ada' },
} as unknown as FeedEntry;

const DEGRADED = {
    reason: 'unreachable',
    lastSuccessAt: TWO_HOURS_AGO,
} as unknown as FeedDegradedReason;

const INVITATION = {
    id: 'invitation-1',
    invitedEmail: 'ada@example.com',
    role: 'editor',
    tokenExpiresAt: '2026-08-01T12:00:00.000Z',
} as unknown as WorkInvitation;

function germanText(node: ReactElement) {
    const { container } = render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
    return container.textContent;
}

describe('the dates on a German Work', () => {
    it('shows when something happened in its activity', () => {
        expect(germanText(<FeedRow workId="work-1" entry={ENTRY} />)).toContain('vor 2 Stunden');
    });

    it('shows when its site last answered', () => {
        expect(germanText(<DegradedBanner degraded={DEGRADED} />)).toContain('vor 2 Stunden');
    });

    it('shows when an error came up', () => {
        const popup = (
            <WorkErrorPopup workId="work-1" message="It broke" updatedAt={TWO_HOURS_AGO} />
        );
        expect(germanText(popup)).toContain('vor 2 Stunden');
    });

    it('shows when an invitation ends', () => {
        const section = (
            <PendingInvitationsSection workId="work-1" invitations={[INVITATION]} canManage />
        );
        expect(germanText(section)).toMatch(/01\.08\.2026, \d{2}:\d{2}/);
    });

    it('names the day of the next sync, still in UTC', () => {
        const monday = '2026-09-21T06:00:00.000Z';
        expect(formatNextSync(monday, 'de')).toBe('Mo., 06:00 UTC');
        expect(formatNextSync(monday, 'en')).toBe('Mon 06:00 UTC');
    });
});
