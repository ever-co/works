import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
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
                    name: 'node',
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

it('keeps both actions of a process in reach beside a long command', async () => {
    const node = {
        id: 'node-1',
        name: 'Studio desk',
        kind: 'node',
        status: 'online',
        capabilities: [],
        viewerRole: 'owner',
    } as unknown as FleetNodeView;

    render(<ProcessesTab node={node} flags={{}} />);

    const actions = (await screen.findByTestId('fleet-process-stop')).parentElement;
    expect(actions).toContainElement(screen.getByTestId('fleet-process-kill'));
    expect(actions).toHaveClass('flex-wrap', 'min-w-[12rem]', 'md:min-w-0');
});
