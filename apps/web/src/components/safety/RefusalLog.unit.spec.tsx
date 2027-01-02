import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { RailRefusalDto, RailRefusalListDto } from '@ever-works/contracts';
import en from '../../../messages/en.json';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/agents', () => ({
    listAgentOptionsAction: vi.fn(),
    findAgentOptionAction: vi.fn(),
}));
vi.mock('@/app/actions/settings/safety', () => ({
    listSafetyRefusalsAction: vi.fn(),
    expandSafetyRefusalsAction: vi.fn(),
}));

import { listAgentOptionsAction } from '@/app/actions/agents';
import {
    expandSafetyRefusalsAction,
    listSafetyRefusalsAction,
} from '@/app/actions/settings/safety';
import { RefusalLog } from './RefusalLog';
import { appendRefusals, refusalLines } from './refusals.shared';

const readLog = vi.mocked(listSafetyRefusalsAction);
const readGroup = vi.mocked(expandSafetyRefusalsAction);

function stop(changes: Partial<RailRefusalDto> = {}): RailRefusalDto {
    return {
        id: 'stop-1',
        railId: 'ladder',
        category: 'machine.admin',
        verdict: 'held',
        reasonCode: 'rung-held',
        subjectType: 'run',
        subjectId: 'run-1',
        agentId: 'agent-1',
        runId: 'run-1',
        summary: '"machine.admin" waits for your approval before it happens.',
        requested: { toolName: 'fleet_services_action' },
        ceiling: null,
        proposalId: null,
        createdAt: '2026-12-20T10:00:00.000Z',
        ...changes,
    };
}

const storm = {
    collapseKey: 'storm',
    railId: 'caps' as const,
    category: 'spend.metered' as const,
    agentId: 'agent-1',
    day: '2026-12-21',
    count: 900,
    firstAt: '2026-12-21T01:00:00.000Z',
    lastAt: '2026-12-21T23:00:00.000Z',
    summary: 'The daily cap is used up.',
};

function page(changes: Partial<RailRefusalListDto> = {}): RailRefusalListDto {
    return { items: [], groups: [], nextCursor: null, total: 0, ...changes };
}

function show(loaded: RailRefusalListDto | null, hasMoreAgents = false) {
    render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
            <RefusalLog
                loaded={loaded}
                agents={[{ id: 'agent-1', name: 'Support' }]}
                hasMoreAgents={hasMoreAgents}
            />
        </NextIntlClientProvider>,
    );
}

async function click(element: HTMLElement) {
    fireEvent.click(element);
    await act(() => Promise.resolve());
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('the lines of the log', () => {
    it('mixes stops and busy days by time and keeps the row two pages share once', () => {
        const first = page({ items: [stop()], groups: [storm], nextCursor: 'later', total: 902 });
        const second = page({
            items: [stop(), stop({ id: 'stop-2', createdAt: '2026-12-19T10:00:00.000Z' })],
            groups: [storm],
            total: 902,
        });
        const log = appendRefusals(first, second);

        expect(refusalLines(log).map((line) => line.id)).toEqual(['storm', 'stop-1', 'stop-2']);
        expect(log.nextCursor).toBeNull();
    });
});

describe('RefusalLog', () => {
    it('says what was stopped, why, by whom, and where to look further', () => {
        show(page({ items: [stop()], total: 1 }));
        const row = screen.getByTestId('refusal-stop-1');

        expect(row).toHaveTextContent('Change a computer');
        expect(row).toHaveTextContent('This kind of work stops for you first.');
        expect(row).toHaveTextContent('Support');
        expect(row).not.toHaveTextContent('waits for your approval before it happens');
        expect(screen.getByRole('link', { name: 'Open the run' })).toHaveAttribute(
            'href',
            '/agents/activity/run-1',
        );
        expect(screen.getByRole('link', { name: 'My Decisions' })).toHaveAttribute(
            'href',
            '/inbox?view=decisions&agentId=agent-1',
        );
    });

    it('leads to the agent when the page has no name for it', () => {
        show(page({ items: [stop({ agentId: 'agent-archived' })], total: 1 }));

        expect(screen.getByRole('link', { name: 'Open the agent' })).toHaveAttribute(
            'href',
            '/agents/agent-archived',
        );
    });

    it('names an agent this page did not load, and leads to it', () => {
        const named = { agentId: 'agent-260', agentName: 'Researcher', canOpenAgent: true };
        show(page({ items: [stop(named)], groups: [{ ...storm, ...named }], total: 901 }));

        const links = screen.getAllByRole('link', { name: 'Researcher' });
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
            '/agents/agent-260',
            '/agents/agent-260',
        ]);
    });

    it('keeps the stops of a deleted agent, and gives no link nobody can follow', () => {
        const deleted = stop({ agentId: 'gone', agentName: null, canOpenAgent: false });
        const foreign = stop({
            id: 'stop-2',
            agentId: 'agent-of-leo',
            agentName: 'Bookkeeper',
            canOpenAgent: false,
        });
        show(page({ items: [deleted, foreign], total: 2 }));

        expect(screen.getByTestId('refusal-stop-1')).toHaveTextContent('Deleted agent');
        expect(screen.getByTestId('refusal-stop-2')).toHaveTextContent('Bookkeeper');
        expect(screen.queryByRole('link', { name: 'Open the agent' })).toBeNull();
        expect(screen.queryByRole('link', { name: 'Bookkeeper' })).toBeNull();
    });

    it('finds an agent for the filter that is not among the loaded ones', async () => {
        vi.mocked(listAgentOptionsAction).mockResolvedValue([
            { id: 'agent-260', name: 'Researcher', slug: 'researcher', status: 'active' },
        ]);
        readLog.mockResolvedValue({ success: true, data: page(), error: null });
        show(page(), true);
        await click(screen.getByRole('button', { name: 'Agent' }));
        const search = await screen.findByTestId('refusals-agent-search');
        fireEvent.change(search, { target: { value: 'rese' } });
        await click(await screen.findByRole('option', { name: 'Researcher' }, { timeout: 3000 }));

        const wanted = expect.objectContaining({ agentId: 'agent-260' });
        expect(readLog).toHaveBeenCalledWith(wanted, undefined);
    });

    it('opens a busy day on request', async () => {
        readGroup.mockResolvedValue({
            success: true,
            data: [stop({ id: 'stop-9', reasonCode: 'cap-reached', summary: storm.summary })],
            error: null,
        });
        show(page({ groups: [storm], total: 900 }));

        expect(screen.getByText('Stopped 900 times on Dec 21, 2026')).toBeInTheDocument();
        await click(screen.getByRole('button', { name: 'Show them' }));

        expect(readGroup).toHaveBeenCalledWith('storm');
        expect(screen.getByTestId('refusal-stop-9')).toHaveTextContent(storm.summary);
        expect(screen.getByText('Only the newest 1 of 900 are listed here.')).toBeInTheDocument();
    });

    it('adds the older rows below the ones on screen', async () => {
        readLog.mockResolvedValue({
            success: true,
            data: page({ items: [stop({ id: 'stop-2' })], total: 2 }),
            error: null,
        });
        show(page({ items: [stop()], nextCursor: '2026-12-20T10:00:00.000Z', total: 2 }));
        await click(screen.getByRole('button', { name: 'Show older' }));

        expect(readLog).toHaveBeenCalledWith(
            expect.objectContaining({ days: 30 }),
            '2026-12-20T10:00:00.000Z',
        );
        expect(screen.getByTestId('refusal-stop-1')).toBeInTheDocument();
        expect(screen.getByTestId('refusal-stop-2')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
    });

    it('offers another try when the log could not be read, and says the rungs still apply', async () => {
        readLog.mockResolvedValue({ success: true, data: page(), error: null });
        show(null);
        expect(screen.getByRole('alert')).toHaveTextContent('Your rungs still apply.');

        await click(screen.getByRole('button', { name: 'Try again' }));
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Nothing was stopped in the last 30 days.')).toBeInTheDocument();
    });
});
