import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rawText } from '@/lib/__tests__/locale-messages';

const { listVisibleNodes, needsALook } = vi.hoisted(() => ({
    listVisibleNodes: vi.fn(),
    needsALook: vi.fn(),
}));

vi.mock('@/lib/api/fleet', () => ({ fleetAPI: { listVisibleNodes, needsALook } }));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: string) =>
            createTranslator({
                locale: 'de',
                messages: localeMessages('de'),
                namespace: namespace as 'fleet',
            }),
    };
});
vi.mock('@/components/fleet/registry', () => ({ FLEET_FEATURE_FLAGS: [] }));
vi.mock('@/lib/fleet-flags', () => ({ readFleetFeatureFlags: () => ({}) }));
vi.mock('@/components/fleet/hub/FleetHubFrame', () => ({
    FleetHubFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/fleet/FleetTelemetryOnMount', () => ({ FleetTelemetryOnMount: () => null }));
vi.mock('@/components/fleet/overview/ComputerCards', () => ({ ComputerCards: () => null }));
vi.mock('@/components/fleet/overview/FleetEmptyState', () => ({
    FleetEmptyState: () => <div data-testid="empty" />,
}));
vi.mock('@/components/fleet/overview/FleetOverviewBlocks', () => ({
    FleetOverviewBlocks: () => null,
}));
vi.mock('@/components/fleet/overview/NeedsALookList', () => ({
    NeedsALookList: ({ initialError }: { initialError: string | null }) => (
        <div data-testid="look">{initialError}</div>
    ),
}));

import FleetOverviewPage from './page';

const HEADLINE = rawText('de', 'fleet.overview.computers.loadFailed');
const NO_ANSWER = rawText('de', 'api.errors.noAnswer');

beforeEach(() => {
    listVisibleNodes.mockReset().mockResolvedValue([]);
    needsALook.mockReset().mockResolvedValue({ items: [], partial: false });
});

describe('the Fleet page when a part does not load', () => {
    it('says that the computers did not load, and why', async () => {
        listVisibleNodes.mockRejectedValue(new Error('Der Server ist überlastet.'));

        render(await FleetOverviewPage());

        const alert = within(screen.getByRole('alert'));
        expect(alert.getByText(HEADLINE)).toBeInTheDocument();
        expect(alert.getByText('Der Server ist überlastet.')).toBeInTheDocument();
        expect(screen.queryByTestId('empty')).not.toBeInTheDocument();
    });

    it('does not say the same sentence twice when the error has no text for people', async () => {
        const hidden = new Error('An error occurred in the Server Components render.');
        listVisibleNodes.mockRejectedValue(hidden);

        render(await FleetOverviewPage());

        const alert = within(screen.getByRole('alert'));
        expect(alert.getAllByText(HEADLINE)).toHaveLength(1);
        expect(alert.getByText(NO_ANSWER)).toBeInTheDocument();
    });

    it('hands the reason of the other part to its list', async () => {
        listVisibleNodes.mockResolvedValue([{ id: 'n1', name: 'Büro', persisted: true }]);
        needsALook.mockRejectedValue(new Error('Der Server ist überlastet.'));

        render(await FleetOverviewPage());

        expect(screen.getByTestId('look')).toHaveTextContent('Der Server ist überlastet.');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
