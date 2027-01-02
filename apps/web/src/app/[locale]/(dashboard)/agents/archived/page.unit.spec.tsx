import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Agent } from '@/lib/api/agents';

const { list } = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/api/agents', () => ({ agentsAPI: { list } }));
vi.mock('@/components/agents/AgentsPageTabs', () => ({ AgentsPageTabs: () => null }));
vi.mock('@/components/agents/ArchivedAgentsList', () => ({
    ArchivedAgentsList: ({ agents, total }: { agents: Agent[]; total: number }) => (
        <p>{`${agents.length} of ${total}`}</p>
    ),
}));

import ArchivedAgentsPage from './page';

const TOTAL = 63;

beforeEach(() => {
    list.mockReset();
    list.mockImplementation(async ({ limit }: { limit: number }) => ({
        data: Array.from({ length: Math.min(limit, TOTAL) }, (_, index) => ({ id: `a${index}` })),
        meta: { total: TOTAL, limit, offset: 0 },
    }));
});

describe('the archived Agents', () => {
    it('hands over how many there are, not only the first 50', async () => {
        render(await ArchivedAgentsPage({}));
        expect(screen.getByText('50 of 63')).toBeTruthy();
        expect(list).toHaveBeenCalledWith({ status: 'archived', limit: 50 });
    });

    it('loads the next 50 after "Show more"', async () => {
        render(await ArchivedAgentsPage({ searchParams: Promise.resolve({ shown: '100' }) }));
        expect(screen.getByText('63 of 63')).toBeTruthy();
    });
});
