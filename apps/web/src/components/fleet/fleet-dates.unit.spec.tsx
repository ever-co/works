import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { FleetNodeView } from '@ever-works/contracts';
import type { ReactElement, ReactNode } from 'react';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { FleetComputersTable } from './computers/FleetComputersTable';
import { DesktopRecordings } from './desktop/DesktopRecordings';
import { DesktopUnavailableCard } from './desktop/DesktopUnavailableCard';
import { HealthCells } from './health/HealthCells';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('./desktop/desktop.shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./desktop/desktop.shared')>()),
    desktopClient: { recordings: () => Promise.resolve({ ok: true, data: [RECORDING] }) },
}));

const NOON = '2026-08-01T12:00:00.000Z';
const LATER = '2026-09-01T12:00:00.000Z';
const GERMAN_DATE_AND_TIME = /01\.08\.2026, \d{2}:\d{2}/;

const RECORDING = {
    viewId: 'view-1',
    startedAt: NOON,
    durationMs: 60_000,
    bytes: 1024,
    expiresAt: LATER,
};

const COMPUTER = {
    id: 'node-1',
    name: 'Studio desk',
    kind: 'desktop-node',
    status: 'online',
    platform: 'linux/x64',
    version: '1.0.0',
    capabilities: [],
    lastHeartbeatAt: NOON,
    createdAt: null,
    persisted: true,
    capabilitiesPinned: false,
    health: { at: NOON, cpuPercent: 12, memPercent: 40, diskPercent: 55 },
} as unknown as FleetNodeView;

function renderInGerman(node: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the dates on a German Fleet page', () => {
    it('shows when a computer last reported', () => {
        const { container } = renderInGerman(
            <FleetComputersTable
                nodes={[COMPUTER]}
                isPending={false}
                onDetails={vi.fn()}
                onRename={vi.fn()}
                onToggleDisabled={vi.fn()}
                onRemove={vi.fn()}
            />,
        );
        expect(container.textContent).toMatch(GERMAN_DATE_AND_TIME);
    });

    it('shows when a computer without a desktop last reported', () => {
        const { container } = renderInGerman(
            <DesktopUnavailableCard
                nodeName="Studio desk"
                blocker="offline"
                hint={null}
                lastSeen={NOON}
                browserSourceAvailable={false}
            />,
        );
        expect(container.textContent).toMatch(GERMAN_DATE_AND_TIME);
    });

    it('shows when a recording was made, also until when it is kept', async () => {
        renderInGerman(<DesktopRecordings nodeId="node-1" nodeName="Studio desk" />);
        expect(await screen.findByText(GERMAN_DATE_AND_TIME)).toBeInTheDocument();
        expect(screen.getByText(/1\. Sept\. 2026/)).toBeInTheDocument();
    });

    it('names the time of a health check', () => {
        renderInGerman(<HealthCells node={COMPUTER} />);
        expect(screen.getByTitle(GERMAN_DATE_AND_TIME)).toBeInTheDocument();
    });
});
