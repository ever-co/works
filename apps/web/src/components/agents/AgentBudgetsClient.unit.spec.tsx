import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';

const intl = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useLocale: () => intl.locale,
    useTranslations: () => (key: string, values?: Record<string, string>) => {
        if (values === undefined) {
            return key;
        }
        return `${key} ${Object.values(values).join(' ')}`;
    },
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
        intl.locale = 'en';
    });

    it('offers the cap form when the budget was read', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        expect(screen.getByTestId('agent-budget-cap-input')).toBeInTheDocument();
        expect(screen.getByTestId('agent-budget-cap-save')).toBeInTheDocument();
    });

    it('reads every text of the card from the budget messages', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        expect(screen.getByRole('heading', { name: 'title' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'refresh' })).toBeInTheDocument();
        expect(screen.getByText('spentThisPeriod')).toBeInTheDocument();
        expect(screen.getByText(/^capOf /)).toBeInTheDocument();
        expect(screen.getByText('percentUsed 25.0%')).toBeInTheDocument();
        expect(screen.getByText(/^window /)).toBeInTheDocument();
        expect(screen.queryByText('Budget')).toBeNull();
        expect(screen.queryByText(/cap used/)).toBeNull();
    });

    it('formats the spend, the cap, the share and the period in the page language', () => {
        intl.locale = 'de';
        const period = {
            ...initial,
            periodStart: '2026-12-15T12:00:00.000Z',
            periodEnd: '2027-01-14T12:00:00.000Z',
        };
        render(<AgentBudgetsClient agentId="agent-1" initial={period} />);

        expect(screen.getByText('12,50 $')).toBeInTheDocument();
        expect(screen.getByText('capOf 50,00 $')).toBeInTheDocument();
        expect(screen.getByText('percentUsed 25,0 %')).toBeInTheDocument();
        expect(screen.getByText('window 15. Dez. 2026 14. Jan. 2027')).toBeInTheDocument();
    });

    // The page of an Agent stopped at 100%, and $49.99 of $50 read 100.0%.
    it('says how far past the cap the Agent went, with the bar full', () => {
        const { container } = render(
            <AgentBudgetsClient
                agentId="agent-1"
                initial={{ ...initial, currentSpendCents: 12_500, capCents: 5_000 }}
            />,
        );

        expect(screen.getByText('percentUsed 250.0%')).toBeInTheDocument();
        const bar = container.querySelector('[style*="width"]');
        expect(bar?.getAttribute('style')).toContain('width: 100%');
    });

    it('never says the whole cap while the Agent is below it', () => {
        render(
            <AgentBudgetsClient
                agentId="agent-1"
                initial={{ ...initial, currentSpendCents: 4_999, capCents: 5_000 }}
            />,
        );

        expect(screen.getByText('percentUsed 99.9%')).toBeInTheDocument();
    });

    it('says no cap is set from the budget messages', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={{ ...initial, capCents: null }} />);

        expect(screen.getByText('noCap')).toBeInTheDocument();
        expect(screen.queryByText(/^capOf /)).toBeNull();
        expect(screen.queryByText(/^percentUsed /)).toBeNull();
    });

    it('says the budget could not be loaded instead of a spend or a cap form', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={null} />);

        expect(screen.getByRole('alert')).toHaveTextContent('readError.title');
        expect(screen.queryByText('spentThisPeriod')).toBeNull();
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
    });

    it('says only the owner can see the budget, with no retry, when the read was refused', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={null} ownerOnly />);

        expect(screen.getByText('readError.ownerOnly')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'readError.retry' })).toBeNull();
        expect(screen.queryByText('spentThisPeriod')).toBeNull();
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
        expect(screen.getByText('spentThisPeriod')).toBeInTheDocument();
    });

    it('says the budget could not be loaded when a refresh fails', async () => {
        getBudget.mockRejectedValueOnce(new Error('API down'));
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        await click('refresh');

        expect(await screen.findByRole('alert')).toHaveTextContent('readError.title');
        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
    });
});
