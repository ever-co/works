import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
    FLEET_VIRTUAL_SYSTEMS,
    type FleetNodeView,
    type FleetVirtualHostOption,
} from '@ever-works/contracts';

// The real English strings, so a sentence with an empty place fails the test.
vi.mock('next-intl', async () => {
    const { testTranslations } = await import('../health/fleet-test-intl');
    return { useLocale: () => 'en', useTranslations: testTranslations };
});
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const virtualOptions = vi.hoisted(() => vi.fn());
vi.mock('@/app/actions/fleet/virtual', () => ({
    createFleetVirtualAction: vi.fn(),
    fleetVirtualOptionsAction: virtualOptions,
    listFleetVirtualChildrenAction: vi.fn(),
}));

import { NewVirtualComputerDialog } from './NewVirtualComputerDialog';
import { VirtualChildRow } from './VirtualChildRow';

const host: FleetVirtualHostOption = {
    nodeId: 'host-1',
    name: 'build-01',
    status: 'online',
    os: 'linux',
    arch: 'x64',
    lastHeartbeatAt: null,
    freeMemoryMiB: 32_768,
    reservedMemoryMiB: 0,
    freeDiskMiB: 409_600,
    kvm: true,
    childCount: 0,
    eligible: true,
    reason: null,
};

async function windowsNote(hosts: FleetVirtualHostOption[]) {
    virtualOptions.mockResolvedValue({
        ok: true,
        data: {
            systemId: 'windows-11',
            hosts,
            systems: FLEET_VIRTUAL_SYSTEMS,
            limits: {},
            autoPickNodeId: hosts[0]?.nodeId ?? null,
        },
    });
    render(<NewVirtualComputerDialog open onClose={() => undefined} />);
    fireEvent.click(await screen.findByLabelText('Windows 11'));
    return screen.getByTestId('fleet-virtual-note');
}

function goneContainer(hostName: string | null) {
    return {
        id: 'child-1',
        name: 'ubuntu-nina',
        origin: 'virtual',
        hostNodeId: 'host-1',
        virtualKind: 'container',
        virtual: {
            state: 'gone',
            phase: 'online',
            systemLabel: 'Ubuntu 26.04',
            cpus: 4,
            memoryGiB: 8,
            diskGiB: null,
            hostName,
        },
    } as unknown as FleetNodeView;
}

describe('virtual computers: the host in a sentence', () => {
    afterEach(cleanup);

    it('says "the host" in the Windows note while no computer can host', async () => {
        expect(await windowsNote([])).toHaveTextContent(
            'The account password is generated on the host and kept only there.',
        );
    });

    it('names the picked host in the Windows note', async () => {
        expect(await windowsNote([host])).toHaveTextContent(
            'The account password is generated on build-01 and kept only there.',
        );
    });

    it('says "the host" when a container is gone and the list does not name its host', () => {
        render(<VirtualChildRow node={goneContainer(null)} />);
        expect(screen.getByTestId('fleet-virtual-row')).toHaveTextContent(/is gone on the host$/);
    });

    it('names the host of a container that is gone when it is known', () => {
        render(<VirtualChildRow node={goneContainer('build-01')} />);
        expect(screen.getByTestId('fleet-virtual-row')).toHaveTextContent(/is gone on build-01$/);
    });
});
