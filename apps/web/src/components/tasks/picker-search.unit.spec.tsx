import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

/**
 * The Agent, Work and Idea pickers of a Task with more entries than one page: each has a search
 * field that asks its own list on the server. With fewer entries they stay the plain `Select`.
 */

const agents = vi.hoisted(() => ({
    listAgentOptionsAction: vi.fn(),
    findAgentOptionAction: vi.fn(),
}));
const works = vi.hoisted(() => ({ getWorks: vi.fn(), getWorkForStatusRefresh: vi.fn() }));
const ideas = vi.hoisted(() => ({ listProposalsAction: vi.fn(), getProposalAction: vi.fn() }));
vi.mock('@/app/actions/agents', () => agents);
vi.mock('@/app/actions/dashboard/works', () => works);
vi.mock('@/app/actions/dashboard/work-proposals', () => ideas);

import { AgentSelect } from './AgentSelect';
import { IdeaSelect } from './IdeaSelect';
import { WorkSelect } from './WorkSelect';

const SEARCH_TIMEOUT = { timeout: 3000 };
const onPick = vi.fn();

function many<T>(count: number, toRow: (index: number) => T): T[] {
    return Array.from({ length: count }, (_, index) => toRow(index));
}

function agent(id: string, name = `Agent ${id}`) {
    return { id, name, slug: id, status: 'active' };
}

function work(id: string, name = `Work ${id}`, userRole = 'owner') {
    return { id, name, kind: 'blog', userRole };
}

function idea(id: string, title = `Idea ${id}`) {
    return { id, title, status: 'pending' };
}

async function openPicker(picker: ReactElement) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            {picker}
        </NextIntlClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('picker')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('picker'));
}

async function searchAndPick(text: string, name: string) {
    fireEvent.change(screen.getByTestId('picker-search'), { target: { value: text } });
    fireEvent.click(await screen.findByRole('option', { name }, SEARCH_TIMEOUT));
}

beforeEach(() => {
    vi.resetAllMocks();
});

describe('AgentSelect', () => {
    const picker = <AgentSelect value="" onValueChange={onPick} noneLabel="None" testId="picker" />;

    it('finds an Agent past the first page', async () => {
        agents.listAgentOptionsAction.mockImplementation(async (_limit: number, text?: string) =>
            text ? [agent('z', 'Zephyr')] : many(101, (i) => agent(`a${i}`)),
        );
        await openPicker(picker);
        await searchAndPick('zep', 'Zephyr');
        expect(agents.listAgentOptionsAction).toHaveBeenLastCalledWith(101, 'zep');
        expect(onPick).toHaveBeenCalledWith('z');
    });

    it.each([3, 100])('has no search field when all %i Agents fit', async (count) => {
        agents.listAgentOptionsAction.mockResolvedValue(many(count, (i) => agent(`a${i}`)));
        await openPicker(picker);
        expect(screen.getAllByRole('option')).toHaveLength(count + 1);
        expect(screen.queryByTestId('picker-search')).toBeNull();
    });
});

describe('IdeaSelect', () => {
    it('finds an Idea past the first page, in the statuses the picker offers', async () => {
        ideas.listProposalsAction.mockImplementation(
            async (_statuses: string[], { search }: { search?: string }) =>
                search ? [idea('z', 'Zoo guide')] : many(101, (i) => idea(`i${i}`)),
        );
        await openPicker(
            <IdeaSelect value="" onValueChange={onPick} noneLabel="None" testId="picker" />,
        );
        await searchAndPick('zoo', 'Zoo guide');
        const [statuses, options] = ideas.listProposalsAction.mock.lastCall ?? [];
        expect(statuses).not.toContain('dismissed');
        expect(options).toEqual({ limit: 101, search: 'zoo' });
        expect(onPick).toHaveBeenCalledWith('z');
    });

    it('has no search field when there are exactly as many Ideas as one page holds', async () => {
        ideas.listProposalsAction.mockResolvedValue(many(100, (i) => idea(`i${i}`)));
        await openPicker(
            <IdeaSelect value="" onValueChange={onPick} noneLabel="None" testId="picker" />,
        );
        expect(screen.getAllByRole('option')).toHaveLength(101);
        expect(screen.queryByTestId('picker-search')).toBeNull();
    });
});

describe('WorkSelect', () => {
    it('finds a Work past the first page, of the kind asked for', async () => {
        works.getWorks.mockImplementation(async ({ search }: { search?: string }) =>
            search
                ? { success: true, works: [work('z', 'Zoo blog')], total: 1 }
                : { success: true, works: many(100, (i) => work(`w${i}`)), total: 250 },
        );
        await openPicker(
            <WorkSelect
                value=""
                onValueChange={onPick}
                noneLabel="None"
                testId="picker"
                kinds={['blog']}
            />,
        );
        await searchAndPick('zoo', 'Zoo blog');
        expect(works.getWorks).toHaveBeenLastCalledWith({
            limit: 100,
            kind: 'blog',
            search: 'zoo',
        });
        expect(onPick).toHaveBeenCalledWith('z');
    });

    it('offers no Work of somebody else in a search either, where only own Works count', async () => {
        const shared = work('s', 'Zoo of a colleague', 'viewer');
        works.getWorks.mockImplementation(async ({ search }: { search?: string }) =>
            search
                ? { success: true, works: [shared, work('z', 'Zoo blog')], total: 2 }
                : { success: true, works: many(101, (i) => work(`w${i}`)), total: 101 },
        );
        await openPicker(
            <WorkSelect
                value=""
                onValueChange={onPick}
                noneLabel="None"
                testId="picker"
                ownedOnly
            />,
        );
        await searchAndPick('zoo', 'Zoo blog');
        expect(screen.queryByText('Zoo of a colleague')).toBeNull();
    });

    it('says that the search failed when the server refuses it', async () => {
        works.getWorks.mockImplementation(async ({ search }: { search?: string }) =>
            search
                ? { success: false, works: [], total: 0, error: 'down' }
                : { success: true, works: many(100, (i) => work(`w${i}`)), total: 250 },
        );
        await openPicker(
            <WorkSelect value="" onValueChange={onPick} noneLabel="None" testId="picker" />,
        );
        fireEvent.change(screen.getByTestId('picker-search'), { target: { value: 'zoo' } });
        const alert = await screen.findByRole('alert', undefined, SEARCH_TIMEOUT);
        expect(alert).toHaveTextContent('The search did not get through.');
    });
});
