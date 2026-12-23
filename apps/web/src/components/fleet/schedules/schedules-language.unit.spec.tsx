import type { ReactNode } from 'react';
import type { FleetNodeView } from '@ever-works/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { NewNodeScheduleDialog } from './NewNodeScheduleDialog';
import { SchedulesPanel } from './SchedulesPanel';

const client = vi.hoisted(() => ({ listAll: vi.fn(), create: vi.fn() }));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/fleet/usage', () => ({ getFleetUsageTaskCostsAction: vi.fn() }));
vi.mock('@/app/actions/fleet-checkouts', () => ({ listNodeCheckoutsAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/schedules', () => ({}));
vi.mock('./ScheduleUsageCost', () => ({ ScheduleUsageCost: () => null }));
vi.mock('./schedules.client', () => ({ schedulesClient: client }));

const NODE = {
    id: 'node-1',
    name: 'Studio PC',
    kind: 'node',
    timeZone: 'UTC',
} as unknown as FleetNodeView;

function inGerman(node: ReactNode) {
    return (
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>
    );
}

function renderInGerman(node: ReactNode) {
    vi.stubEnv('TZ', 'UTC');
    render(inGerman(node));
}

it('says in German how often a computer runs something, and on which day next', async () => {
    client.listAll.mockResolvedValue({
        ok: true,
        data: {
            commands: [
                {
                    kind: 'schedule',
                    id: 'command-1',
                    scheduleId: 'node_schedule:command-1',
                    name: 'Backup',
                    command: 'backup.sh',
                    nodeId: 'node-1',
                    nodeTimeZone: 'UTC',
                    cadence: { kind: 'weekdays', at: '02:00', timezone: 'node' },
                    cadenceHuman: 'weekdays 02:00',
                    enabled: true,
                    nextRunAt: '2027-01-05T02:00:00.000Z',
                },
            ],
            agentSessions: [
                {
                    id: 'recurring_task:task-1',
                    taskId: 'task-1',
                    name: 'Links',
                    agentName: 'Iris',
                    cadenceRaw: 'FREQ=DAILY;INTERVAL=2',
                    cadenceHuman: 'Every 2 days',
                    nextRunAt: '2027-01-06T03:30:00.000Z',
                    paused: false,
                },
            ],
        },
    });
    renderInGerman(<SchedulesPanel node={NODE} nodes={[NODE]} />);

    const row = await screen.findByTestId('fleet-schedule-row');
    expect(row).toHaveTextContent('Montag bis Freitag um 02:00');
    expect(row).toHaveTextContent('Di., 02:00');
    const sessions = screen.getByTestId('fleet-schedules-agent-sessions');
    expect(sessions).toHaveTextContent('Iris · Alle 2 Tage');
    expect(sessions).toHaveTextContent('Mi., 03:30');
});

it('asks in German before it saves a schedule', async () => {
    client.create.mockResolvedValue({
        ok: false,
        error: {
            code: 'confirmation_required',
            details: {
                class: 'confirm',
                action: 'create',
                name: 'Backup',
                nodeName: 'Studio PC',
                command: 'backup.sh',
                shell: 'bash',
                folder: '/home/studio',
                cadenceHuman: 'weekdays 02:00',
            },
        },
    });
    renderInGerman(
        <NewNodeScheduleDialog
            node={NODE}
            nodes={[NODE]}
            mode="create"
            prefill={{ command: 'backup.sh' }}
            onSaved={vi.fn()}
            onClose={vi.fn()}
        />,
    );
    fireEvent.change(screen.getByTestId('fleet-schedule-name'), { target: { value: 'Backup' } });
    fireEvent.click(screen.getByTestId('fleet-schedule-save'));

    const confirmation = await screen.findByTestId('fleet-schedule-confirm');
    expect(confirmation).toHaveTextContent('Wann: Montag bis Freitag um 02:00, nach der Uhr');
});

it('names the time zone of the visitor, without a mismatch to the server page', async () => {
    client.listAll.mockResolvedValue({ ok: true, data: { commands: [], agentSessions: [] } });
    const panel = inGerman(<SchedulesPanel node={NODE} nodes={[NODE]} />);
    vi.stubEnv('TZ', 'Europe/Berlin');
    const container = document.createElement('div');
    container.innerHTML = renderToString(panel);

    vi.stubEnv('TZ', 'Asia/Tokyo');
    const onRecoverableError = vi.fn();
    await act(async () => {
        hydrateRoot(container, panel, { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container).toHaveTextContent('Asia/Tokyo');
});

it('says in German why a schedule never runs, and keeps a reason it does not know', async () => {
    const schedule = (id: string, reason: string) => ({
        kind: 'schedule',
        id,
        scheduleId: `node_schedule:${id}`,
        name: id,
        command: 'backup.sh',
        nodeId: 'node-1',
        nodeTimeZone: 'UTC',
        cadence: { kind: 'weekdays', at: '02:00', timezone: 'node' },
        cadenceHuman: 'weekdays 02:00',
        enabled: true,
        nextRunAt: null,
        neverRuns: { reason, hint: `NEVER RUNS · ${reason}` },
    });
    client.listAll.mockResolvedValue({
        ok: true,
        data: {
            commands: [schedule('Backup', 'node-unsupported'), schedule('Links', 'out-of-paper')],
            agentSessions: [],
        },
    });

    renderInGerman(<SchedulesPanel node={NODE} nodes={[NODE]} />);

    expect(
        await screen.findByText('WIRD NIE AUSGEFÜHRT · Node auf Studio PC aktualisieren'),
    ).toBeInTheDocument();
    expect(screen.getByText('NEVER RUNS · out-of-paper')).toBeInTheDocument();
});
