import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/agents', () => ({
    getAgentBudgetAction: vi.fn(),
    setAgentBudgetCapAction: vi.fn(),
}));

import { getAgentBudgetAction } from '@/app/actions/agents';
import { AgentBudgetsClient } from './AgentBudgetsClient';

const initial: AgentBudgetSnapshot = {
    currentSpendCents: 1250,
    capCents: 5000,
    intervalUnit: 'month',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
    currency: 'USD',
};

const getBudget = vi.mocked(getAgentBudgetAction);

/** Clicks, then lets the read the click started settle before the test looks. */
async function click(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
    await act(() => Promise.resolve());
}

describe('AgentBudgetsClient', () => {
    beforeEach(() => {
        getBudget.mockReset();
    });

    it('offers the cap form when the budget was read', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        expect(screen.getByTestId('agent-budget-cap-input')).toBeInTheDocument();
        expect(screen.getByTestId('agent-budget-cap-save')).toBeInTheDocument();
    });

    it('says the budget could not be loaded instead of a spend or a cap form', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={null} />);

        expect(screen.getByRole('alert')).toHaveTextContent('readError.title');
        expect(screen.queryByText('Spent this period')).toBeNull();
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
    });

    it('says only the owner can see the budget, with no retry, when the read was refused', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={null} ownerOnly />);

        expect(screen.getByText('readError.ownerOnly')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'readError.retry' })).toBeNull();
        expect(screen.queryByText('Spent this period')).toBeNull();
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
    });

    it('shows the budget and the cap form once a retry reads it', async () => {
        getBudget.mockRejectedValueOnce(new Error('API down'));
        getBudget.mockResolvedValueOnce(initial);
        render(<AgentBudgetsClient agentId="agent-1" initial={null} />);

        await click('readError.retry');

        expect(getBudget).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert')).toHaveTextContent('readError.title');
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();

        await click('readError.retry');

        expect(await screen.findByTestId('agent-budget-cap-input')).toBeInTheDocument();
        expect(getBudget).toHaveBeenCalledTimes(2);
        expect(getBudget).toHaveBeenLastCalledWith('agent-1');
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Spent this period')).toBeInTheDocument();
    });

    it('says the budget could not be loaded when a refresh fails', async () => {
        getBudget.mockRejectedValueOnce(new Error('API down'));
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        await click('Refresh');

        expect(await screen.findByRole('alert')).toHaveTextContent('readError.title');
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
    });
});
