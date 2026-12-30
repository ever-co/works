import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { RunLedgerRow } from '@ever-works/contracts';
import messages from '../../../messages/en.json';
import type { MissionLiveRuns } from './mission-live-runs';

/** The Mission page's Live runs box: what is going on now, in the texts of the English bundle. */

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: React.ComponentProps<'a'>) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

const getMissionLiveRunsAction = vi.fn();
vi.mock('@/app/actions/dashboard/missions', () => ({
    getMissionLiveRunsAction: (...args: unknown[]) => getMissionLiveRunsAction(...args),
}));

import { MissionLiveRunsPanel } from './MissionLiveRunsPanel';

const NOW = new Date('2026-12-27T10:00:00.000Z');
const POLL_MS = 5_000;

function run(overrides: Partial<RunLedgerRow>): RunLedgerRow {
    return {
        id: 'run-1',
        agentId: 'agent-1',
        agentName: 'Editor',
        agentArchived: false,
        triggerKind: 'task',
        status: 'running',
        startedAt: '2026-12-27T09:55:00.000Z',
        createdAt: '2026-12-27T09:54:00.000Z',
        finishedAt: null,
        durationMs: null,
        costCents: null,
        totalTokens: null,
        summary: null,
        errorMessage: null,
        currentActivity: null,
        taskId: 'task-1',
        taskTitle: 'Write ten recipes',
        missionId: 'm1',
        missionTitle: null,
        workId: null,
        workName: null,
        scheduleKey: null,
        awaitingInput: false,
        queuedReason: null,
        attentionReason: null,
        ...overrides,
    };
}

function live(overrides: Partial<MissionLiveRuns> = {}): MissionLiveRuns {
    const runs = overrides.runs ?? [];
    return { runs, runTotal: runs.length, ideas: [], hasMoreIdeas: false, ...overrides };
}

async function open(isOwner = true) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC" now={NOW}>
            <MissionLiveRunsPanel missionId="m1" isOwner={isOwner} />
        </NextIntlClientProvider>,
    );
    await wait(0);
}

async function wait(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

function setTab(state: DocumentVisibilityState) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
}

beforeEach(() => {
    getMissionLiveRunsAction.mockReset();
    vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('MissionLiveRunsPanel', () => {
    it('lists each run with its Task, Agent, state and time, and links to it', async () => {
        getMissionLiveRunsAction.mockResolvedValue(
            live({
                runs: [
                    run({ id: 'going', currentActivity: 'Reading the sources' }),
                    run({ id: 'queued', status: 'queued', startedAt: null }),
                    run({
                        id: 'asking',
                        status: 'completed',
                        awaitingInput: true,
                        finishedAt: '2026-12-25T10:00:00.000Z',
                    }),
                ],
                ideas: [{ id: 'idea-1', title: 'A soup finder', status: 'building' }],
            }),
        );

        await open();

        const rows = screen.getAllByTestId('mission-live-run');
        expect(rows.map((row) => row.getAttribute('href'))).toEqual([
            '/agents/activity/going',
            '/agents/activity/queued',
            '/agents/activity/asking',
            '/ideas/idea-1',
        ]);
        expect(within(rows[0]).getByText('Write ten recipes')).toBeTruthy();
        expect(within(rows[0]).getByText('Editor')).toBeTruthy();
        expect(within(rows[0]).getByText('Running')).toBeTruthy();
        expect(within(rows[0]).getByText('5m 00s')).toBeTruthy();
        expect(within(rows[0]).getByText('Reading the sources')).toBeTruthy();
        expect(within(rows[1]).getByText('Waiting')).toBeTruthy();
        expect(within(rows[1]).getByText('6m 00s')).toBeTruthy();
        expect(within(rows[2]).getByText('Awaiting input')).toBeTruthy();
        expect(within(rows[2]).getByText('2 days ago')).toBeTruthy();
        expect(within(rows[3]).getByText('A soup finder')).toBeTruthy();
        expect(within(rows[3]).getByText('Building')).toBeTruthy();
        expect(screen.queryByTestId('mission-live-runs-empty')).toBeNull();
    });

    it('asks again while a run is going, and stops when nothing is left', async () => {
        getMissionLiveRunsAction
            .mockResolvedValueOnce(live({ runs: [run({})] }))
            .mockResolvedValueOnce(live());

        await open();
        await wait(POLL_MS);

        expect(screen.getByText('No active runs.')).toBeTruthy();
        await wait(POLL_MS * 4);
        expect(getMissionLiveRunsAction).toHaveBeenCalledTimes(2);
    });

    it('does not ask while the tab is in the background, and asks once on the way back', async () => {
        getMissionLiveRunsAction.mockResolvedValue(live({ runs: [run({})] }));

        await open();
        setTab('hidden');
        await wait(POLL_MS * 4);
        expect(getMissionLiveRunsAction).toHaveBeenCalledTimes(1);

        setTab('visible');
        await wait(0);
        expect(getMissionLiveRunsAction).toHaveBeenCalledTimes(2);
    });

    it('does not keep asking for a run that waits for a person', async () => {
        getMissionLiveRunsAction.mockResolvedValue(
            live({ runs: [run({ status: 'completed', awaitingInput: true })] }),
        );

        await open();
        await wait(POLL_MS * 4);

        expect(getMissionLiveRunsAction).toHaveBeenCalledTimes(1);
    });

    it('says when the runs could not be loaded and tries again', async () => {
        getMissionLiveRunsAction
            .mockRejectedValueOnce(new Error('down'))
            .mockResolvedValueOnce(live({ runs: [run({})] }));

        await open();
        expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
        expect(screen.queryByText('No active runs.')).toBeNull();

        fireEvent.click(screen.getByText('Try again'));
        await wait(0);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Write ten recipes')).toBeTruthy();
    });

    it('says where the other Ideas are when it does not list them all', async () => {
        const idea = { id: 'idea-1', title: 'A soup finder', status: 'queued' } as const;
        getMissionLiveRunsAction
            .mockResolvedValueOnce(live({ ideas: [idea], hasMoreIdeas: true }))
            .mockResolvedValueOnce(live({ ideas: [idea] }));
        const note = /^More Ideas are queued or being built\..*“Ideas” on this page\.$/;

        await open();
        expect(screen.getByText(note)).toBeTruthy();

        await wait(POLL_MS);
        expect(screen.queryByText(note)).toBeNull();
    });

    it('links to the rest of the runs, and tells a colleague whose runs these are', async () => {
        getMissionLiveRunsAction.mockResolvedValue(live({ runs: [run({})], runTotal: 13 }));

        await open(false);

        const more = screen.getByTestId('mission-live-runs-more');
        expect(more.textContent).toBe('12 more runs');
        expect(more.getAttribute('href')).toContain('mission=m1');
        expect(screen.getByText('Only your own runs are listed here.')).toBeTruthy();
    });
});
