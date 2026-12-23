import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('../machine/MachineTabNotice', () => ({ MachineTabNotice: () => null }));
vi.mock('../machine/OperationCard', () => ({ OperationCard: () => null }));
vi.mock('../machine/RootRequiredDialog', () => ({ RootRequiredDialog: () => null }));
vi.mock('./ComposeView', () => ({ ComposeView: () => null }));
vi.mock('./RunContainerDialog', () => ({ RunContainerDialog: () => null }));
vi.mock('./ShellInsideButton', () => ({
    ShellInsideButton: () => <button type="button">shell inside</button>,
}));
vi.mock('@/app/actions/fleet/machine', () => ({
    fleetContainerAction: vi.fn(),
    listFleetImagesAction: vi.fn(async () => new Promise(() => {})),
    pruneFleetImagesAction: vi.fn(),
    pullFleetImageAction: vi.fn(),
    removeFleetImageAction: vi.fn(),
    runFleetContainerAction: vi.fn(),
    listFleetContainersAction: vi.fn(async () => ({
        ok: true,
        data: {
            docker: { installed: true, daemonRunning: true },
            containers: [
                {
                    id: 'a1b2c3d4e5f6',
                    name: 'garden-web',
                    image: 'registry.example.com/northwind/garden-web:2026.12.1',
                    state: 'running',
                    status: 'Up 3 days',
                    ports: [],
                    createdAt: null,
                    composeProject: null,
                    composeService: null,
                    cpuPercent: 1,
                    memBytes: 1,
                    isNode: false,
                    actions: ['stop', 'restart'],
                    confirmation: {},
                },
            ],
            sampledAt: '2026-12-22T10:00:00.000Z',
        },
    })),
}));

import DockerTab from './DockerTab';

const node = {
    id: 'node-1',
    name: 'Studio desk',
    kind: 'node',
    status: 'online',
    capabilities: [],
    viewerRole: 'owner',
} as unknown as FleetNodeView;

it('breaks a long image name before it pushes the actions out of the table', async () => {
    render(<DockerTab node={node} flags={{}} />);

    const image = await screen.findByText('registry.example.com/northwind/garden-web:2026.12.1');
    expect(image.closest('td')).toHaveClass(
        'min-w-[9rem]',
        'max-w-[12rem]',
        '[overflow-wrap:anywhere]',
    );
    const actions = screen
        .getByTestId('fleet-docker-container')
        .querySelector('td:last-child > div');
    expect(actions).toHaveClass('flex-wrap', 'min-w-[14rem]');
});

it('keeps the actions of a container on one line where the table is wide enough', async () => {
    render(<DockerTab node={node} flags={{}} />);

    const row = await screen.findByTestId('fleet-docker-container');
    expect(row.querySelector('td:last-child > div')).toHaveClass('@min-[72rem]:min-w-max');
    expect(row.closest('table')?.parentElement).toHaveClass('@container');
});

it('gives the shell menu no more room than its button, so it shares a line with the others', async () => {
    render(<DockerTab node={node} flags={{}} />);

    const shell = await screen.findByRole('button', { name: 'shell inside' });
    expect(shell.parentElement).toHaveClass('shrink-0');
});
