import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('../machine/MachineTabNotice', () => ({ MachineTabNotice: () => null }));
vi.mock('../machine/RootRequiredDialog', () => ({ RootRequiredDialog: () => null }));
vi.mock('@/app/actions/fleet/machine', () => ({
    signalFleetProcessAction: vi.fn(),
    listFleetProcessesAction: vi.fn(async () => ({
        ok: true,
        data: {
            total: 1,
            gpus: [],
            processes: [
                {
                    pid: 4120,
                    name: 'ever-works-node',
                    cpuPercent: 1,
                    memBytes: 1,
                    owner: 'mara',
                    runtimeSec: 60,
                    command: 'node /srv/garden/server/dist/main.js --port 3000 --log-level info',
                    protected: null,
                },
            ],
        },
    })),
}));

import ProcessesTab from './ProcessesTab';

it('shortens a long command before it pushes the actions out of the table', async () => {
    const node = {
        id: 'node-1',
        name: 'Studio desk',
        kind: 'node',
        status: 'online',
        capabilities: [],
        viewerRole: 'owner',
    } as unknown as FleetNodeView;

    render(<ProcessesTab node={node} flags={{}} />);

    const command = await screen.findByTitle(/--log-level info$/);
    expect(command).toHaveClass('truncate', 'w-full', 'max-w-0', 'min-w-[9rem]');
    expect(screen.getByText('ever-works-node')).toHaveClass('whitespace-nowrap');
    expect(screen.getByTestId('fleet-process-stop')).toBeInTheDocument();
    expect(screen.getByTestId('fleet-process-kill')).toBeInTheDocument();
});
