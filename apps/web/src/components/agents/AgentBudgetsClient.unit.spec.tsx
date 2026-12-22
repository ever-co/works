import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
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

import { AgentBudgetsClient } from './AgentBudgetsClient';

const initial: AgentBudgetSnapshot = {
    currentSpendCents: 1250,
    capCents: 5000,
    intervalUnit: 'month',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
    currency: 'USD',
};

describe('AgentBudgetsClient', () => {
    it('offers the cap form when the budget was read', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} canSetCap />);

        expect(screen.getByTestId('agent-budget-cap-input')).toBeInTheDocument();
        expect(screen.getByTestId('agent-budget-cap-save')).toBeInTheDocument();
    });

    it('keeps the readout alone when the budget could not be read', () => {
        render(<AgentBudgetsClient agentId="agent-1" initial={initial} />);

        expect(screen.queryByTestId('agent-budget-cap-input')).toBeNull();
        expect(screen.getByText('Spent this period')).toBeInTheDocument();
    });
});
