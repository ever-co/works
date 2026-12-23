import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type {
    FleetCheckoutView,
    FleetFileEntryView,
    FleetNodeView,
    FleetSessionView,
} from '@ever-works/contracts';

/**
 * Labels are longer in German and in Russian than in English. These rows keep
 * every action in reach and every name readable by taking a second line
 * instead of leaving their card or covering their neighbour.
 */

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'de',
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));
vi.mock('@/components/ui/tooltip', () => ({
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../modules', () => ({}));
vi.mock('@/app/actions/fleet/machine', () => ({
    fleetServiceAction: vi.fn(),
    listFleetServicesAction: vi.fn(async () => ({
        ok: true,
        data: {
            managers: ['systemd'],
            services: [
                {
                    id: 'systemd:system:ssh.service',
                    name: 'ssh.service',
                    description: null,
                    manager: 'systemd',
                    scope: 'system',
                    state: 'running',
                    since: null,
                    exitCode: null,
                    atBoot: true,
                    pid: 1,
                    cpuPercent: 0,
                    memBytes: 1,
                    actions: ['restart', 'stop'],
                    confirmation: {},
                    blastRadius: { kind: 'ssh', sentence: 'It cuts the remote access.' },
                    root: { required: false, allowed: true },
                    isNode: false,
                },
            ],
        },
    })),
}));
vi.mock('@/app/actions/fleet-checkouts', () => ({
    archiveCheckoutAction: vi.fn(),
    deleteCheckoutAction: vi.fn(),
    listFleetCheckoutsAction: vi.fn(async () => new Promise(() => {})),
    listNodeCheckoutsAction: vi.fn(async () => new Promise(() => {})),
    refreshCheckoutAction: vi.fn(),
    restoreCheckoutAction: vi.fn(),
    syncCheckoutAction: vi.fn(),
}));
vi.mock('@/app/actions/settings/fleet', () => ({
    getFleetCostCeilingAction: vi.fn(async () => new Promise(() => {})),
    setFleetCostCeilingAction: vi.fn(),
}));
vi.mock('@/app/actions/fleet/usage', () => ({ getFleetUsageTaskCostsAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/schedules', () => ({
    runScheduleNow: vi.fn(),
    pauseSchedule: vi.fn(),
    resumeSchedule: vi.fn(),
}));
vi.mock('../sessions/SessionAttentionBox', () => ({ SessionAttentionBox: () => null }));
vi.mock('../checkouts/NewCheckoutDialog', () => ({ NewCheckoutDialog: () => null }));
vi.mock('../sessions/CleanUpButton', () => ({ CleanUpButton: () => null }));
vi.mock('../schedules/NewNodeScheduleDialog', () => ({ NewNodeScheduleDialog: () => null }));
vi.mock('../schedules/ScheduleRunHistory', () => ({ ScheduleRunHistory: () => null }));
vi.mock('../schedules/ScheduleUsageCost', () => ({ ScheduleUsageCost: () => null }));
vi.mock('../schedules/schedules.client', () => ({
    schedulesClient: {
        listAll: vi.fn(async () => ({
            ok: true,
            data: {
                agentSessions: [],
                commands: [
                    {
                        id: 'schedule-1',
                        name: 'Nightly backup of the garden guides',
                        command: '/srv/garden/scripts/backup.sh',
                        cadence: { kind: 'daily', at: '02:00', timezone: 'node' },
                        cadenceHuman: 'daily 02:00',
                        enabled: true,
                        running: false,
                        linkUp: true,
                        neverRuns: null,
                        lastRun: null,
                        nextRunAt: null,
                        nodeTimeZone: 'UTC',
                        syncState: 'synced',
                    },
                ],
            },
        })),
    },
}));

import { FleetCostCeiling } from '@/components/settings/FleetCostCeiling';
import { CheckoutsPanel } from '../checkouts/CheckoutsPanel';
import { ComputerHeader } from '../computer/ComputerHeader';
import { FilesGrid } from '../files/FilesGrid';
import { SchedulesPanel } from '../schedules/SchedulesPanel';
import ServicesTab from '../services/ServicesTab';
import { SessionCard } from '../sessions/SessionCard';
import { SessionHeader } from '../sessions/SessionHeader';

const node = {
    id: 'node-1',
    name: 'Studio desk',
    kind: 'node',
    status: 'online',
    platform: 'linux/x64',
    capabilities: [],
    viewerRole: 'owner',
    timeZone: 'UTC',
} as unknown as FleetNodeView;

const session = {
    id: 'session-1',
    title: 'Which photos should the spring catalogue use?',
    kind: 'shell',
    provider: 'shell',
    state: 'idle',
    startedBy: 'user:1',
    userId: '1',
    cwd: '/srv/garden',
} as unknown as FleetSessionView;

describe('Fleet rows with long labels', () => {
    it('lets the actions of a computer take a second line', () => {
        render(<ComputerHeader node={node} />);

        expect(screen.getByTestId('fleet-computer-actions')).toHaveClass('flex-wrap');
    });

    it('moves the state of a session to a second line before it hides the title', () => {
        render(<SessionCard session={session} nodeName="Studio desk" now={new Date()} />);

        const title = screen.getByTestId('fleet-session-card-title');
        expect(title.parentElement).toHaveClass('flex-[1_1_10rem]');
        expect(title.closest('header')).toHaveClass('flex-wrap');
    });

    it('gives the menu of a session no more room than its button, so the state stays on one line', () => {
        render(
            <SessionCard
                session={session}
                nodeName="Studio desk"
                now={new Date()}
                menu={<button type="button">menu</button>}
            />,
        );

        const box = screen.getByRole('button', { name: 'menu' }).parentElement;
        expect(box).toHaveClass('shrink-0');
        expect(box?.parentElement).toBe(screen.getByTestId('fleet-session-card-state'));
    });

    it('gives the title of a session page its own line when the state needs the room', () => {
        const act = vi.fn();
        render(
            <SessionHeader
                session={session}
                nodeName="Studio desk"
                viewerUserId="1"
                now={new Date()}
                role="viewer"
                canDrive={false}
                onTakeKeyboard={act}
                onWatchOnly={act}
                onRename={act}
                onEnd={act}
                onRestart={act}
                onCopyLink={act}
                onShortcuts={act}
            />,
        );

        const title = screen.getByTestId('fleet-session-title');
        expect(title.closest('h1')).toHaveClass('flex-wrap');
        expect(title).toHaveAttribute('title', session.title);
    });

    it('keeps room for the name of a schedule beside its time', async () => {
        render(<SchedulesPanel node={node} nodes={[node]} />);

        const name = await screen.findByText('Nightly backup of the garden guides');
        expect(name.closest('button')).toHaveClass('flex-[1_1_14rem]');
    });

    it('keeps every action of a service in reach and its warning on one line', async () => {
        render(<ServicesTab node={node} flags={{}} />);

        const stop = await screen.findByTestId('fleet-service-stop');
        expect(stop.parentElement).toHaveClass('flex-wrap', 'min-w-[16rem]', 'md:min-w-0');
        expect(screen.getByTestId('fleet-service-risk')).toHaveClass('whitespace-nowrap');
        const menu = screen.getByRole('button', { name: 'more' });
        expect(menu.closest('.shrink-0')?.parentElement).toBe(stop.parentElement);
    });

    it('shows the whole kind of a file and offers a cut name in full', () => {
        const name = 'a-very-long-file-name-of-the-spring-catalogue-with-all-pictures.pdf';
        const entry = {
            name,
            kind: 'file',
            size: 10,
            modifiedAt: null,
            credentialShaped: true,
        } as unknown as FleetFileEntryView;
        render(
            <FilesGrid
                entries={[entry]}
                selected={new Set()}
                folderLabel="/"
                canGoUp={false}
                disabled={false}
                onToggle={vi.fn()}
                onToggleAll={vi.fn()}
                onOpen={vi.fn()}
                onUp={vi.fn()}
            />,
        );

        expect(screen.getByText(name)).toHaveAttribute('title', name);
        expect(screen.getByText(name).previousElementSibling).toHaveClass('shrink-0');
        expect(screen.getByTestId('fleet-files-row')).toHaveClass('min-w-[40rem]');
        expect(screen.getByText(/flags\.credential/)).not.toHaveClass('truncate');
    });

    it('lets the actions of a checkout take a second line', () => {
        const checkout = {
            id: 'checkout-1',
            nodeId: 'node-1',
            path: '/srv/garden',
            kind: 'clone',
            state: 'ready',
            lastCommand: null,
            createdBy: 'discovery',
            repository: 'northwind-example/garden',
            branch: 'main',
            createdAt: '2026-12-22T10:00:00.000Z',
            lastSeenAt: '2026-12-22T10:00:00.000Z',
        } as unknown as FleetCheckoutView;
        render(<CheckoutsPanel mode="hub" nodes={[node]} initial={{ rows: [checkout], bin: 0 }} />);

        expect(screen.getByTestId('fleet-checkout-refresh').parentElement).toHaveClass('flex-wrap');
    });

    it('gives the hint of the daily cost ceiling a line of its own when it needs one', () => {
        render(<FleetCostCeiling />);

        const row = screen.getByTestId('fleet-cost-ceiling-save').parentElement;
        expect(row).toHaveClass('flex-wrap');
        expect(row?.firstElementChild).toHaveClass('flex-[1_1_18rem]');
    });
});
