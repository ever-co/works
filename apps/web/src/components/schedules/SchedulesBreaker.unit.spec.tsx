import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
    useLocale: () => 'en-GB',
    useTranslations: () => (key: string, values?: object) =>
        values ? `${key} ${JSON.stringify(values)}` : key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/components/time-zone/PageTimeZone', () => ({ usePageTimeZone: () => 'UTC' }));
vi.mock('@/components/tasks/AgentSelect', () => ({
    AgentSelect: ({ onValueChange }: { onValueChange: (id: string) => void }) => (
        <button onClick={() => onValueChange('agent-1')}>choose Nora</button>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/app/actions/dashboard/schedules', () => ({
    previewPauseAllSchedules: vi.fn(),
    pauseAllSchedules: vi.fn(),
    getUndoableSchedulePause: vi.fn(),
    undoSchedulePause: vi.fn(),
}));

import { toast } from 'sonner';
import {
    getUndoableSchedulePause,
    pauseAllSchedules,
    previewPauseAllSchedules,
    undoSchedulePause,
} from '@/app/actions/dashboard/schedules';
import type { ScheduleBulkPauseResult, SchedulePausePreview } from '@/lib/api/schedules';
import { SchedulesBreaker } from './SchedulesBreaker';

const NORA = { id: 'agent-1', name: 'Nora' };
const EVERYTHING = { agent: null };

const preview = (over: Partial<SchedulePausePreview> = {}): SchedulePausePreview => ({
    agentName: null,
    count: 12,
    includesHeartbeat: true,
    missionCount: 1,
    leftOutCount: 0,
    inFlightRunCount: 2,
    limit: 500,
    tooMany: false,
    degraded: [],
    ...over,
});

const batch = (over: Partial<ScheduleBulkPauseResult> = {}): ScheduleBulkPauseResult => ({
    bulkActionId: 'batch-1',
    scope: 'workspace',
    agentId: null,
    agentName: null,
    pausedCount: 12,
    pausedAt: '2026-12-25T18:00:00.000Z',
    undoUntil: '2026-12-25T18:15:00.000Z',
    undoSecondsLeft: 900,
    includedHeartbeat: true,
    inFlightRunCount: 2,
    skipped: 0,
    degraded: [],
    ...over,
});

function show(asking: { agent: typeof NORA | null } | null) {
    const spies = { onCloseQuestion: vi.fn(), onChanged: vi.fn(), onShowPaused: vi.fn() };
    render(<SchedulesBreaker asking={asking} {...spies} />);
    return spies;
}

const confirmButton = () => screen.getByTestId('schedules-pause-all-confirm');
const count = () => screen.findByTestId('schedules-pause-all-count');

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(previewPauseAllSchedules).mockResolvedValue({ ok: true, preview: preview() });
    vi.mocked(getUndoableSchedulePause).mockResolvedValue({ ok: true, batch: null });
});

afterEach(() => vi.useRealTimers());

describe('SchedulesBreaker: the question', () => {
    it('says how many are paused and which runs go on, and links to them', async () => {
        show(EVERYTHING);

        expect(await count()).toHaveTextContent('willPause {"count":12}');
        expect(screen.getByText('withMissions {"count":1}')).toBeInTheDocument();
        expect(screen.getByText(/runsGoOn {"count":2}/)).toBeInTheDocument();
        expect(screen.getByRole('link')).toHaveAttribute(
            'href',
            '/activity?view=runs&g=month&status=queued%2Crunning',
        );
    });

    it('pauses the workspace only after the typed word, then offers Undo', async () => {
        vi.mocked(pauseAllSchedules).mockResolvedValue({ ok: true, paused: batch() });
        const { onCloseQuestion, onChanged } = show(EVERYTHING);
        await count();
        expect(confirmButton()).toBeDisabled();

        fireEvent.change(screen.getByTestId('schedules-pause-all-word'), {
            target: { value: 'pause' },
        });
        fireEvent.click(confirmButton());

        await waitFor(() => expect(onCloseQuestion).toHaveBeenCalled());
        expect(pauseAllSchedules).toHaveBeenCalledWith({ scope: 'workspace' }, 'PAUSE');
        expect(onChanged).toHaveBeenCalled();
        expect(screen.getByTestId('schedules-paused-together')).toHaveTextContent('18:15');
    });

    it('pauses one agent with one click and without a word', async () => {
        vi.mocked(pauseAllSchedules).mockResolvedValue({ ok: true, paused: batch() });
        show({ agent: NORA });
        await count();
        expect(screen.queryByTestId('schedules-pause-all-word')).toBeNull();

        fireEvent.click(confirmButton());

        const nora = { scope: 'agent', agentId: 'agent-1' };
        await waitFor(() => expect(pauseAllSchedules).toHaveBeenCalledWith(nora, undefined));
    });

    it('offers one agent instead when the workspace has too many schedules', async () => {
        vi.mocked(previewPauseAllSchedules).mockResolvedValueOnce({
            ok: true,
            preview: preview({ count: 640, tooMany: true }),
        });
        show(EVERYTHING);
        expect(await count()).toHaveTextContent('tooMany {"count":640,"limit":500}');
        expect(confirmButton()).toBeDisabled();

        fireEvent.click(screen.getByText('choose Nora'));

        await waitFor(() =>
            expect(previewPauseAllSchedules).toHaveBeenLastCalledWith({
                scope: 'agent',
                agentId: 'agent-1',
            }),
        );
        await waitFor(() => expect(confirmButton()).toBeEnabled());
        expect(screen.getByText('choose Nora')).toBeInTheDocument();
    });

    it('says how many stayed on, and calls it a failure when none could be paused', async () => {
        vi.mocked(pauseAllSchedules).mockResolvedValueOnce({
            ok: true,
            paused: batch({ pausedCount: 11, skipped: 1 }),
        });
        const { onChanged } = show({ agent: NORA });
        await count();
        fireEvent.click(confirmButton());
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith('done {"count":11} doneLeftOut {"count":1}'),
        );

        vi.mocked(toast.success).mockClear();
        vi.mocked(onChanged).mockClear();
        vi.mocked(pauseAllSchedules).mockResolvedValueOnce({
            ok: true,
            paused: batch({ pausedCount: 0, skipped: 12 }),
        });
        await waitFor(() => expect(confirmButton()).toBeEnabled());
        fireEvent.click(confirmButton());
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('failed'));
        expect(toast.success).not.toHaveBeenCalled();
        expect(onChanged).toHaveBeenCalled();
    });

    it('keeps the question open and says so when the connection drops', async () => {
        vi.mocked(pauseAllSchedules).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        const { onCloseQuestion } = show({ agent: NORA });
        await count();
        fireEvent.click(confirmButton());

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswer'));
        expect(onCloseQuestion).not.toHaveBeenCalled();
        expect(confirmButton()).toBeInTheDocument();
    });

    it('says that nothing was changed when the schedules cannot be counted', async () => {
        vi.mocked(previewPauseAllSchedules).mockResolvedValueOnce({ ok: false });
        show(EVERYTHING);

        expect(await screen.findByRole('alert')).toHaveTextContent('countFailed');
        expect(confirmButton()).toBeDisabled();
        fireEvent.click(screen.getByText('retry'));
        expect(await count()).toHaveTextContent('willPause');
    });
});

describe('SchedulesBreaker: the way back', () => {
    it('undoes a pause made earlier and says what was left alone', async () => {
        vi.mocked(getUndoableSchedulePause).mockResolvedValue({ ok: true, batch: batch() });
        vi.mocked(undoSchedulePause).mockResolvedValue({
            ok: true,
            undone: {
                bulkActionId: 'batch-1',
                restored: 11,
                skipped: 1,
                skippedReasons: { changed: 1 },
            },
        });
        const { onChanged } = show(null);

        fireEvent.click(await screen.findByTestId('schedules-paused-together-undo'));

        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(toast.success).toHaveBeenCalledWith(
            'undonePartly {"restored":11,"total":12} undoLeftAlone.changed {"count":1}',
        );
        expect(screen.queryByTestId('schedules-paused-together')).toBeNull();
    });

    it('does not call an undo that resumed nothing a success', async () => {
        vi.mocked(getUndoableSchedulePause).mockResolvedValue({ ok: true, batch: batch() });
        vi.mocked(undoSchedulePause).mockResolvedValue({
            ok: true,
            undone: {
                bulkActionId: 'batch-1',
                restored: 0,
                skipped: 12,
                skippedReasons: { failed: 12 },
            },
        });
        show(null);

        fireEvent.click(await screen.findByTestId('schedules-paused-together-undo'));

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'undonePartly {"restored":0,"total":12} undoLeftAlone.failed {"count":12}',
            ),
        );
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('keeps Undo when the connection drops', async () => {
        vi.mocked(getUndoableSchedulePause).mockResolvedValue({ ok: true, batch: batch() });
        vi.mocked(undoSchedulePause).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        const { onChanged } = show(null);

        fireEvent.click(await screen.findByTestId('schedules-paused-together-undo'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswer'));
        expect(screen.getByTestId('schedules-paused-together-undo')).toBeInTheDocument();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('takes Undo away when its time is over, and shows the way to the paused ones', async () => {
        vi.useFakeTimers();
        const almostOver = batch({ undoSecondsLeft: 30 });
        vi.mocked(getUndoableSchedulePause).mockResolvedValueOnce({ ok: true, batch: almostOver });
        const { onShowPaused } = show(null);
        await act(async () => {});
        expect(screen.getByTestId('schedules-paused-together-undo')).toBeInTheDocument();

        await act(async () => vi.advanceTimersByTime(61_000));

        expect(screen.queryByTestId('schedules-paused-together-undo')).toBeNull();
        expect(screen.getByTestId('schedules-paused-together')).toHaveTextContent('undoOver');
        fireEvent.click(screen.getByTestId('schedules-paused-together-show'));
        expect(onShowPaused).toHaveBeenCalled();
    });
});
