import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

// The real English strings, so the sentence is read the way a person reads it.
vi.mock('next-intl', async () => {
    const { testTranslations } = await import('../health/fleet-test-intl');
    return { useLocale: () => 'en', useTranslations: testTranslations };
});
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
}));
vi.mock('@/app/actions/fleet/usage', () => ({ getFleetUsageTaskCostsAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/schedules', () => ({
    runScheduleNow: vi.fn(),
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
}));
vi.mock('./NewNodeScheduleDialog', () => ({ NewNodeScheduleDialog: () => null }));
vi.mock('./ScheduleRunHistory', () => ({ ScheduleRunHistory: () => null }));
vi.mock('./ScheduleUsageCost', () => ({ ScheduleUsageCost: () => null }));
vi.mock('./schedules.shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./schedules.shared')>()),
    viewerTimeZone: () => 'Europe/Paris',
}));
const listAll = vi.hoisted(() => vi.fn());
vi.mock('./schedules.client', () => ({ schedulesClient: { listAll } }));

import { SchedulesPanel } from './SchedulesPanel';

const node = (timeZone: string) =>
    ({ id: 'node-1', name: 'Build box', kind: 'node', timeZone }) as never;

async function agentSessionsOn(timeZone: string, paused = false) {
    listAll.mockResolvedValue({
        ok: true,
        data: {
            commands: [],
            agentSessions: [
                {
                    id: 'recurring_task:t-1',
                    taskId: 't-1',
                    name: 'Quality loop',
                    agentName: 'Builder',
                    cadenceHuman: 'Every Monday at 02:00',
                    nextRunAt: '2027-01-04T02:00:00.000Z',
                    lastRunAt: null,
                    paused,
                },
            ],
        },
    });
    render(<SchedulesPanel node={node(timeZone)} nodes={[node(timeZone)]} />);
    return screen.findByTestId('fleet-schedules-agent-sessions');
}

describe('SchedulesPanel: when an Agent session runs next', () => {
    afterEach(cleanup);

    it('says "next" once and adds the viewer\'s time when the two clocks differ', async () => {
        const section = await agentSessionsOn('UTC');
        expect(section).toHaveTextContent('Every Monday at 02:00next Mon 02:00 (Mon 03:00 yours)');
    });

    it("shows one time when the computer is on the viewer's clock", async () => {
        const section = await agentSessionsOn('Europe/Paris');
        expect(section).toHaveTextContent('Every Monday at 02:00next Mon 03:00');
        expect(section).not.toHaveTextContent('yours');
    });

    it('says a paused session is paused and shows no next time', async () => {
        const section = await agentSessionsOn('UTC', true);
        expect(section).toHaveTextContent('Every Monday at 02:00paused');
        expect(section).not.toHaveTextContent('next');
    });
});
