import type { ReactElement, ReactNode } from 'react';
import type { FleetNodeView } from '@ever-works/contracts';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { HealthMetrics } from '../health/overview/HealthMetrics';
import { OperationCard } from '../machine/OperationCard';
import { ComputerCards } from '../overview/ComputerCards';

const actions = vi.hoisted(() => ({ getFleetOperationAction: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/settings/fleet', () => ({ clearFleetNodeModelThrottleAction: vi.fn() }));
vi.mock('@/app/actions/fleet/machine', () => ({
    cancelFleetOperationAction: vi.fn(),
    getFleetOperationAction: actions.getFleetOperationAction,
}));

const CHECKED_AT = '2026-12-22T10:00:00.000Z';

const COMPUTER = {
    id: 'node-1',
    name: 'Studio desk',
    kind: 'node',
    status: 'online',
    platform: 'linux/x64',
    version: '1.0.0',
    capabilities: [],
    lastHeartbeatAt: CHECKED_AT,
    createdAt: null,
    persisted: true,
    health: {
        at: CHECKED_AT,
        cpuPercent: 31.2,
        memPercent: 58,
        diskPercent: 40,
        loadAvg1: 1.93,
        cpuCores: 4,
    },
} as unknown as FleetNodeView;

function showIn(locale: string, content: ReactElement) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            {content}
        </NextIntlClientProvider>,
    );
}

describe('the numbers of a computer', () => {
    it.each([
        ['en', ['31%', '58%', '40%']],
        ['de', ['31\u00a0%', '58\u00a0%', '40\u00a0%']],
        ['tr', ['%31', '%58', '%40']],
    ])('are written the way %s does on its card', (locale, shares) => {
        showIn(locale, <ComputerCards nodes={[COMPUTER]} />);

        const health = screen.getByTestId('fleet-computer-card-health').textContent;
        for (const share of shares) {
            expect(health).toContain(share);
        }
    });

    it.each([
        ['en', '1.93'],
        ['de', '1,93'],
    ])('are written the way %s does for its load', (locale, load) => {
        showIn(locale, <HealthMetrics node={COMPUTER} now={Date.parse(CHECKED_AT)} />);

        const cards = screen.getAllByTestId('fleet-health-card').map((card) => card.textContent);
        expect(cards.some((card) => card?.includes(load))).toBe(true);
    });

    it.each([
        ['en', '45%'],
        ['tr', '%45'],
    ])('are written the way %s does while an operation runs', async (locale, progress) => {
        actions.getFleetOperationAction.mockResolvedValue({
            ok: true,
            data: { state: 'running', progress: { percent: 45 } },
        });
        showIn(
            locale,
            <OperationCard operationId="operation-1" title="redis:7" doneTitle="redis:7" />,
        );

        expect(await screen.findByText(progress)).toBeInTheDocument();
    });
});
