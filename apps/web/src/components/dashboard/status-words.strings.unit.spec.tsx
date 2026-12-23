import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ActivityStatusBadge } from '@/components/activity-log/ActivityStatusBadge';
import { AgentTerminalClient } from '@/components/terminal/AgentTerminalClient';
import type { Task } from '@/lib/api/tasks';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { RecentTasks } from './RecentTasks';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

vi.mock('@/components/terminal/TerminalPane', () => ({
    TerminalPane: () => null,
}));

const TASK_IN_PROGRESS = {
    id: 'task-1',
    slug: 'T-1',
    title: 'Write the release notes',
    status: 'in_progress',
    priority: 'p2',
    updatedAt: '2026-12-01T09:00:00.000Z',
} as unknown as Task;

function renderInGerman(children: ReactNode) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            {children}
        </NextIntlClientProvider>,
    );
}

describe('the status words of Tasks, activities and runs', () => {
    afterEach(cleanup);

    it('shows the status of a recent Task in the language of the page', () => {
        renderInGerman(<RecentTasks tasks={[TASK_IN_PROGRESS]} />);

        expect(screen.getByText('In Bearbeitung')).toBeInTheDocument();
    });

    it('shows the status of an activity in the language of the page', () => {
        renderInGerman(<ActivityStatusBadge status="completed" />);

        expect(screen.getByText('Abgeschlossen')).toBeInTheDocument();
    });

    it('names a run of the terminal picker in the language of the page', () => {
        const run = {
            id: 'run-1',
            status: 'failed',
            triggerKind: 'manual',
            createdAt: '2026-12-01T09:00:00.000Z',
            summary: null,
        } as const;
        renderInGerman(<AgentTerminalClient agentId="agent-1" runs={[run]} initialRunId={null} />);

        expect(screen.getByRole('option')).toHaveTextContent(/· Manuell · Fehlgeschlagen$/);
    });
});
