import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const { getAgent, getBudget, budgetsClient, FakeApiResponseError } = vi.hoisted(() => {
    class FakeApiResponseError extends Error {
        readonly statusCode: number;

        constructor(message: string, statusCode: number) {
            super(message);
            this.statusCode = statusCode;
        }
    }
    return {
        getAgent: vi.fn(),
        getBudget: vi.fn(),
        budgetsClient: vi.fn<(props: Record<string, unknown>) => null>(() => null),
        FakeApiResponseError,
    };
});

vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('NEXT_NOT_FOUND');
    },
}));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { get: getAgent, getBudget } }));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError: FakeApiResponseError }));
vi.mock('@/lib/fleet-flags', () => ({
    readFleetFeatureFlags: () => ({ FLEET_USAGE_SCAN_ENABLED: false }),
}));
vi.mock('@/components/agents/AgentBudgetsClient', () => ({ AgentBudgetsClient: budgetsClient }));
vi.mock('@/components/agents/AgentFleetUsageRows', () => ({ AgentFleetUsageRows: () => null }));

import AgentBudgetsPage from './page';

const snapshot = {
    currentSpendCents: 1250,
    capCents: 5000,
    intervalUnit: 'month',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
    currency: 'USD',
};

async function renderPage() {
    const page = await AgentBudgetsPage({
        params: Promise.resolve({ id: 'agent-1', locale: 'en' }),
    });
    render(page);
    expect(budgetsClient).toHaveBeenCalledTimes(1);
    return budgetsClient.mock.calls[0][0];
}

describe('AgentBudgetsPage', () => {
    beforeEach(() => {
        getAgent.mockReset();
        getBudget.mockReset();
        budgetsClient.mockClear();
        getAgent.mockResolvedValue({ id: 'agent-1', name: 'Researcher' });
    });

    it('hands the card the budget it read', async () => {
        getBudget.mockResolvedValue(snapshot);

        const props = await renderPage();

        expect(props).toMatchObject({ agentId: 'agent-1', initial: snapshot, ownerOnly: false });
    });

    it('hands the card no budget and no zero spend when the read fails', async () => {
        getBudget.mockRejectedValue(new FakeApiResponseError('API down', 503));

        const props = await renderPage();

        expect(props).toMatchObject({ initial: null, ownerOnly: false });
    });

    it('tells the card the budget is the owner only when the API refuses the viewer', async () => {
        getBudget.mockRejectedValue(new FakeApiResponseError('Agent agent-1 not found.', 404));

        const props = await renderPage();

        expect(props).toMatchObject({ initial: null, ownerOnly: true });
    });
});
