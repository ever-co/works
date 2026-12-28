import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { NO_AGENTS_LIST_FILTERS } from '@/lib/agents-list-filters';
import type { Agent } from '@/lib/api/agents';

const mocks = vi.hoisted(() => ({
    replace: vi.fn(),
    refresh: vi.fn(),
    listMore: vi.fn(),
    query: 'tab=shared',
}));

vi.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    usePathname: () => '/agents',
    useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));
vi.mock('@/app/actions/agents', () => ({
    getAgentStatusesAction: vi.fn().mockResolvedValue([]),
    listMoreAgentsAction: mocks.listMore,
}));
vi.mock('./AgentCard', () => ({
    AgentCard: ({ agent }: { agent: Agent }) => <article>{agent.name}</article>,
}));

import { AgentsCatalog, type AgentsCatalogProps } from './AgentsCatalog';

const agent = (id: string) => ({ id, name: `Agent ${id}` }) as Agent;

async function show(props: Partial<AgentsCatalogProps>) {
    await act(async () => {
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
                <AgentsCatalog
                    agents={[agent('1'), agent('2')]}
                    total={2}
                    view="shared"
                    filters={NO_AGENTS_LIST_FILTERS}
                    failed={false}
                    {...props}
                />
            </NextIntlClientProvider>,
        );
    });
}

async function press(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
}

describe('AgentsCatalog', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.query = 'tab=shared';
    });

    it('puts the chosen status in the address and keeps the tab', async () => {
        await show({});

        expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
        await press('Error');

        expect(mocks.replace).toHaveBeenCalledWith('/agents?tab=shared&status=error', {
            scroll: false,
        });
    });

    it('searches once the typing stops, together with the chosen status', async () => {
        vi.useFakeTimers();
        try {
            await show({ filters: { status: 'paused', scope: null, search: '' } });
            fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pre' } });
            fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' press ' } });
            expect(mocks.replace).not.toHaveBeenCalled();

            await act(async () => {
                vi.advanceTimersByTime(400);
            });

            expect(mocks.replace).toHaveBeenCalledTimes(1);
            expect(mocks.replace).toHaveBeenCalledWith(
                '/agents?tab=shared&status=paused&search=press',
                { scroll: false },
            );
        } finally {
            vi.useRealTimers();
        }
    });

    it('loads the next Agents of the same list, and shows none of them twice', async () => {
        mocks.listMore.mockResolvedValue({ agents: [agent('2'), agent('3')], total: 3 });
        const filters = { status: 'error', scope: null, search: '' } as const;
        await show({ total: 3, filters });
        expect(screen.getByText('Showing 2 of 3')).toBeInTheDocument();

        await press('Load more');

        expect(mocks.listMore).toHaveBeenCalledWith('shared', filters, 2);
        expect(screen.getAllByRole('article').map((card) => card.textContent)).toEqual([
            'Agent 1',
            'Agent 2',
            'Agent 3',
        ]);
        expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    });

    it('keeps the cards and says so when the next Agents cannot be loaded', async () => {
        mocks.listMore.mockResolvedValue(null);
        await show({ total: 70 });

        await press('Load more');

        expect(screen.getAllByRole('article')).toHaveLength(2);
        expect(screen.getByRole('alert')).toHaveTextContent('More Agents could not be loaded');
        expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();
    });

    it('offers to reset the filters when nothing matches', async () => {
        mocks.query = 'tab=shared&status=error';
        await show({ agents: [], total: 0, filters: { status: 'error', scope: null, search: '' } });

        expect(screen.getByText('No Agent matches.')).toBeInTheDocument();
        await press('Reset filters');

        expect(mocks.replace).toHaveBeenCalledWith('/agents?tab=shared', { scroll: false });
    });

    it('never shows a failed read as an empty list', async () => {
        await show({ agents: [], total: 0, failed: true });

        expect(screen.queryByText('No Agents yet.')).toBeNull();
        expect(screen.getByRole('alert')).toHaveTextContent('Your Agents could not be loaded.');
        await press('Try again');

        expect(mocks.refresh).toHaveBeenCalledTimes(1);
    });
});
