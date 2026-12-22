import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { GoalSession } from '@/lib/api/goals';
import type { Meeting } from '@/lib/api/meetings';
import type { OwnerBudgetSummary } from '@/lib/api/missions';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { BudgetSummaryCard } from '@/components/budgets/BudgetSummaryCard';
import { GoalResultsPanel } from '@/components/goals/GoalResultsPanel';
import { MeetingCard } from '@/components/meetings/MeetingCard';
import { NotificationDropdown } from './NotificationDropdown';

const { NOTIFICATION } = vi.hoisted(() => ({
    NOTIFICATION: {
        id: 'notification-1',
        type: 'info',
        title: 'Your Work is ready',
        message: 'tasks-app was published',
        isRead: false,
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/app/actions/notifications', () => ({
    getNotifications: () => Promise.resolve({ success: true, notifications: [NOTIFICATION] }),
    getUnreadNotificationCount: () => Promise.resolve({ success: true, count: 1 }),
}));

const NOON = '2026-08-01T12:00:00.000Z';

const BUDGET: OwnerBudgetSummary = {
    ownerType: 'mission',
    ownerId: 'mission-1',
    periodStart: '2026-10-01T00:00:00.000Z',
    periodEnd: '2026-11-01T00:00:00.000Z',
    currentSpendCents: 1500,
    capCents: 5000,
    currency: 'usd',
    percentUsed: 30,
    allowOverage: true,
    blocked: false,
};

const SESSION = {
    taskId: 'task-1',
    taskSlug: 'T-1',
    iteration: 1,
    summary: 'All tests pass',
    finishedAt: NOON,
    costCents: 12,
} as unknown as GoalSession;

const MEETING = {
    id: 'meeting-1',
    title: 'Weekly review',
    source: 'manual',
    startedAt: NOON,
    endedAt: null,
    hasTranscript: false,
    participants: [],
} as unknown as Meeting;

function renderInGerman(node: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the dates on a German page', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('names the month of a budget, also west of UTC', () => {
        vi.stubEnv('TZ', 'America/New_York');
        const { container } = renderInGerman(<BudgetSummaryCard summary={BUDGET} />);
        expect(container).toHaveTextContent('Oktober 2026');
    });

    it('shows when the last result of a Goal came in', () => {
        const { container } = renderInGerman(<GoalResultsPanel sessions={[SESSION]} />);
        expect(container.textContent).toMatch(/1\. Aug\., \d{2}:\d{2}/);
    });

    it('shows when a meeting started', () => {
        const { container } = renderInGerman(<MeetingCard meeting={MEETING} />);
        expect(container.textContent).toMatch(/01\.08\.2026, \d{2}:\d{2}/);
    });

    it('says how long ago a notification came in', async () => {
        renderInGerman(<NotificationDropdown />);
        fireEvent.click(screen.getAllByRole('button')[0]);
        expect(await screen.findByText('vor 2 Stunden')).toBeInTheDocument();
    });
});
