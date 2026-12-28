import type { PublishedBoardDto } from '@ever-works/contracts/api';
import type { PublishedBoardReader } from './published-board-reader';
import type { SharedViewAnswer } from './shared-view-answer';

// Twins of `SHARED_VIEW_LIMITS` in `@ever-works/contracts/api`, so that the server contracts stay
// out of the visitor's browser. The spec pins both to the contract.
export const REFRESH_MS = 20_000;
export const THROTTLED_REFRESH_MS = 60_000;

export const IDLE_STOP_MS = 30 * 60_000;
const CLOCK_TICK_MS = 15_000;

const SIGNS_OF_LIFE = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const;

export type ReadProblem = 'throttled' | 'unavailable';

export interface PublishedBoardState {
    board: PublishedBoardDto | null;
    /** The server's time in milliseconds, so that ages do not depend on the visitor's clock. */
    now: number;
    phase: 'live' | 'paused' | 'notActive';
    problem: ReadProblem | null;
    isReading: boolean;
}

export interface PublishedBoardFeed {
    getState: () => PublishedBoardState;
    subscribe: (listener: () => void) => () => void;
    /** Starts the refreshes and returns the function that ends them. */
    start: () => () => void;
    refresh: () => Promise<void>;
    resume: () => Promise<void>;
}

function readTimeOf(board: PublishedBoardDto | null): number {
    if (!board) return 0;
    return Date.parse(board.generatedAt);
}

export function firstBoardState(
    board: PublishedBoardDto | null,
    problem: ReadProblem | null,
): PublishedBoardState {
    return {
        board,
        now: readTimeOf(board),
        phase: 'live',
        problem,
        isReading: false,
    };
}

/**
 * Keeps an open page live: a read every 20 seconds, none while the tab is hidden, a slower one
 * after a refusal, and a stop after half an hour without a sign of life.
 */
export function createPublishedBoardFeed(
    read: PublishedBoardReader,
    first: PublishedBoardState,
): PublishedBoardFeed {
    const listeners = new Set<() => void>();
    let state = first;
    let isRunning = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let clockOffset = 0;
    let lastSignOfLife = 0;
    let nextReadAt = 0;

    function update(change: Partial<PublishedBoardState>) {
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }

    function waitAfterRead(): number {
        if (state.problem === 'throttled') return THROTTLED_REFRESH_MS;
        return REFRESH_MS;
    }

    function scheduleNextRead() {
        clearTimeout(refreshTimer);
        const canRead = isRunning && state.phase === 'live' && !document.hidden;
        if (!canRead) return;
        refreshTimer = setTimeout(readOrPause, Math.max(0, nextReadAt - Date.now()));
    }

    function readOrPause() {
        const isIdle = Date.now() - lastSignOfLife >= IDLE_STOP_MS;
        if (isIdle) {
            update({ phase: 'paused' });
            return;
        }
        void refresh();
    }

    function show(answer: SharedViewAnswer<PublishedBoardDto>) {
        switch (answer.kind) {
            case 'ok': {
                const now = Date.parse(answer.value.generatedAt);
                clockOffset = now - Date.now();
                update({ board: answer.value, now, problem: null, isReading: false });
                return;
            }
            case 'notActive':
                update({ board: null, phase: 'notActive', problem: null, isReading: false });
                return;
            case 'throttled':
            case 'unavailable':
                update({ problem: answer.kind, isReading: false });
        }
    }

    async function refresh() {
        if (state.isReading || state.phase === 'notActive') return;
        clearTimeout(refreshTimer);
        update({ isReading: true });
        show(await read());
        nextReadAt = Date.now() + waitAfterRead();
        scheduleNextRead();
    }

    async function resume() {
        if (state.phase === 'notActive') return;
        lastSignOfLife = Date.now();
        update({ phase: 'live' });
        await refresh();
    }

    function noteSignOfLife() {
        lastSignOfLife = Date.now();
    }

    function tickClock() {
        const showsAges = state.board !== null && !document.hidden;
        if (showsAges) update({ now: Date.now() + clockOffset });
    }

    function onVisibilityChange() {
        if (!document.hidden) {
            noteSignOfLife();
            tickClock();
        }
        scheduleNextRead();
    }

    function start() {
        const startedAt = Date.now();
        const clockTimer = setInterval(tickClock, CLOCK_TICK_MS);
        isRunning = true;
        lastSignOfLife = startedAt;
        if (state.board) clockOffset = state.now - startedAt;
        nextReadAt = startedAt + waitAfterRead();
        scheduleNextRead();

        document.addEventListener('visibilitychange', onVisibilityChange);
        SIGNS_OF_LIFE.forEach((event) =>
            window.addEventListener(event, noteSignOfLife, { passive: true }),
        );

        return function stop() {
            isRunning = false;
            clearTimeout(refreshTimer);
            clearInterval(clockTimer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            SIGNS_OF_LIFE.forEach((event) => window.removeEventListener(event, noteSignOfLife));
        };
    }

    return {
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        start,
        refresh,
        resume,
    };
}
