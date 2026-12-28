import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Task } from '@/lib/api/tasks';

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('@/lib/api/agent-overview', () => ({}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ refresh: mocks.refresh }),
}));

import { RecentTasksCard } from './AgentRecentTasks';
import { RunActivityCard } from './AgentRunActivity';

function show(children: React.ReactNode) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {children}
        </NextIntlClientProvider>,
    );
}

function runDays(...counts: [runs: number, failures: number][]) {
    return counts.map(([runs, failures], index) => ({
        date: `2026-12-0${index + 1}`,
        runs,
        failures,
    }));
}

describe('Recent Tasks of an Agent', () => {
    it('links each Task and says where it stands', () => {
        const task = { id: 'task-1', title: 'Ship the pricing page', status: 'in_review' } as Task;
        show(<RecentTasksCard tasks={[task]} />);

        expect(screen.getByRole('link', { name: 'Ship the pricing page' })).toHaveAttribute(
            'href',
            '/tasks/task-1',
        );
        expect(screen.getByText('In review')).toBeInTheDocument();
    });

    it('tells a new Agent from a list that could not be read', () => {
        show(<RecentTasksCard tasks={[]} />);
        expect(screen.getByText(/This Agent has no Tasks yet/)).toBeInTheDocument();

        show(<RecentTasksCard tasks={null} />);
        expect(screen.getByRole('alert')).toHaveTextContent('The Tasks could not be loaded.');
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });
});

describe('Runs of an Agent per day', () => {
    it('draws a bar per day, failed runs apart, and says the same in a table', () => {
        const days = runDays([4, 1], [0, 0], [2, 0]);
        show(<RunActivityCard agentId="agent-1" activity={{ days, isIncomplete: false }} />);

        expect(screen.getByRole('img', { name: 'Runs: 6. Failed: 1.' })).toBeInTheDocument();
        const bars = screen.getAllByTestId('agent-runs-bar');
        const heights = bars.map((bar) =>
            [...bar.children].map((part) => (part as HTMLElement).style.height),
        );
        expect(heights).toEqual([['25%', '75%'], [], ['50%']]);

        fireEvent.pointerEnter(bars[0]);
        expect(screen.getByText('Runs: 4. Failed: 1.')).toBeInTheDocument();

        const rows = within(screen.getByRole('table', { hidden: true })).getAllByRole('row', {
            hidden: true,
        });
        expect(rows.map((row) => row.textContent)).toEqual([
            'DayRunsFailed',
            'Dec 320',
            'Dec 200',
            'Dec 141',
        ]);
    });

    it('shows no chart for an Agent that did not run', () => {
        const days = runDays([0, 0], [0, 0]);
        show(<RunActivityCard agentId="agent-1" activity={{ days, isIncomplete: false }} />);

        expect(screen.getByText('No runs in the last 30 days.')).toBeInTheDocument();
        expect(screen.queryByRole('img')).toBeNull();
        expect(screen.queryByRole('table', { hidden: true })).toBeNull();
    });

    it('says when the runs could not be read', () => {
        show(<RunActivityCard agentId="agent-1" activity={null} />);

        expect(screen.getByRole('alert')).toHaveTextContent('The runs could not be loaded.');
    });
});
