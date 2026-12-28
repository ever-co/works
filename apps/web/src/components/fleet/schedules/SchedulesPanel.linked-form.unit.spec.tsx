import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ query: '' }));
vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: (ns: string) => {
        const t = (key: string) => `${ns}.${key}`;
        return Object.assign(t, { has: () => true });
    },
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href }, children),
}));
vi.mock('@/app/actions/fleet/usage', () => ({ getFleetUsageTaskCostsAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/schedules', () => ({
    runScheduleNow: vi.fn(),
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
}));
vi.mock('./NewNodeScheduleDialog', () => ({
    NewNodeScheduleDialog: ({ mode, initial }: { mode: string; initial: { name: string } }) => (
        <p data-testid="form">{`${mode}: ${initial.name}`}</p>
    ),
}));
vi.mock('./ScheduleRunHistory', () => ({ ScheduleRunHistory: () => null }));
vi.mock('./ScheduleUsageCost', () => ({ ScheduleUsageCost: () => null }));
vi.mock('./schedules.client', () => ({
    schedulesClient: {
        listAll: vi.fn(async () => ({
            ok: true,
            data: {
                agentSessions: [],
                commands: [
                    {
                        id: 'cmd-1',
                        name: 'Nightly backup',
                        command: 'backup',
                        cadence: { kind: 'cron', cron: '0 2 * * *' },
                        cadenceHuman: 'Every day at 02:00',
                        enabled: true,
                        running: false,
                        linkUp: true,
                        syncState: 'synced',
                        neverRuns: null,
                        nextRunAt: null,
                        lastRun: null,
                    },
                ],
            },
        })),
    },
}));

import { SchedulesPanel } from './SchedulesPanel';

const node = { id: 'node-1', name: 'Build box', kind: 'node', timeZone: 'UTC' } as never;

async function openWith(query: string) {
    nav.query = query;
    render(<SchedulesPanel node={node} nodes={[node]} />);
    await screen.findByTestId('fleet-schedule-row');
}

describe("SchedulesPanel: the Schedules list opens a schedule's form here", () => {
    afterEach(cleanup);

    it('opens the copy form, and the edit form with the computer to move it to', async () => {
        await openWith('tab=schedules&duplicate=cmd-1');
        expect((await screen.findByTestId('form')).textContent).toBe('duplicate: Nightly backup');
        cleanup();
        await openWith('tab=schedules&edit=cmd-1');
        expect((await screen.findByTestId('form')).textContent).toBe('edit: Nightly backup');
    });

    it('opens nothing without a link, or for a schedule that is gone', async () => {
        await openWith('tab=schedules');
        expect(screen.queryByTestId('form')).toBeNull();
        cleanup();
        await openWith('tab=schedules&edit=deleted');
        expect(screen.queryByTestId('form')).toBeNull();
    });
});
