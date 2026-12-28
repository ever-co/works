import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { AgentRunSession } from '@/lib/api/agents.shared';
import type { Task } from '@/lib/api/tasks';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { TaskDueChip } from './TaskDueChip';
import { TaskRecurringSection } from './TaskRecurringSection';
import { TaskRunsHistory } from './TaskRunsHistory';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/actions/tasks', () => ({}));
vi.mock('@/app/actions/work-source-repository', () => ({}));

const NOON = '2026-08-01T12:00:00.000Z';
const GERMAN_DATE_AND_TIME = /\d{2}\.0[78]\.2026, \d{2}:\d{2}/;
const EACH_GERMAN_DATE_AND_TIME = /\d{2}\.0[78]\.2026, \d{2}:\d{2}/g;

const RECURRING_TASK = {
    id: 'task-1',
    slug: 'T-1',
    title: 'Send the invoices',
    status: 'todo',
    priority: 'p3',
    isRecurring: true,
    recurrenceRule: null,
    recurrenceCron: '0 9 * * *',
    recurrenceTimezone: 'UTC',
    nextOccurrenceAt: NOON,
    recurrenceEndsAt: NOON,
    recurrenceMaxOccurrences: null,
    recurrenceOccurredCount: 4,
    recurrenceMaxOpenInstances: null,
    recurrenceSkippedAt: NOON,
    parentRecurringTaskId: null,
} as unknown as Task;

const RUN = {
    id: 'run-1',
    agentId: 'agent-abcdef12',
    status: 'completed',
    startedAt: NOON,
    finishedAt: NOON,
    createdAt: NOON,
} as unknown as AgentRunSession;

function renderInGerman(node: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the dates on a German Task', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('shows the due date, with the time in the tooltip', () => {
        renderInGerman(<TaskDueChip task={{ dueAt: NOON, status: 'done' }} />);
        const chip = screen.getByTestId('task-due-chip');
        expect(chip).toHaveTextContent('1. Aug.');
        expect(chip.title).toMatch(GERMAN_DATE_AND_TIME);
    });

    it('shows when it runs next, when it ends and when it was skipped', () => {
        const { container } = renderInGerman(<TaskRecurringSection task={RECURRING_TASK} />);
        const dates = container.textContent.match(EACH_GERMAN_DATE_AND_TIME);
        expect(dates).toHaveLength(2);
        expect(container).toHaveTextContent('1. Aug. 2026');
    });

    it.each([
        ['UTC', '2026-12-31T23:59:59.999Z'],
        ['America/New_York', '2027-01-01T04:59:59.999Z'],
        ['Unknown/Zone', '2026-12-31T23:59:59.999Z'],
    ])('ends on the day that was chosen in %s, also for a visitor in Berlin', (zone, endsAt) => {
        vi.stubEnv('TZ', 'Europe/Berlin');
        const task = { ...RECURRING_TASK, recurrenceTimezone: zone, recurrenceEndsAt: endsAt };
        const { container } = renderInGerman(<TaskRecurringSection task={task} />);
        expect(container).toHaveTextContent('31. Dez. 2026');
    });

    it('shows when each run started', () => {
        const { container } = renderInGerman(<TaskRunsHistory runs={[RUN]} />);
        expect(container.textContent).toMatch(GERMAN_DATE_AND_TIME);
    });
});
