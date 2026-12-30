'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getUndoableSchedulePause } from '@/app/actions/dashboard/schedules';
import type { ScheduleBulkPause } from '@/lib/api/schedules';

/** The list is read again as often. */
const REFRESH_MS = 60_000;

export interface PausedTogether {
    batch: ScheduleBulkPause;
    /** The time for Undo ran out while the page was open. */
    isOver: boolean;
}

function onlyIfOver(paused: PausedTogether | null): PausedTogether | null {
    if (paused?.isOver) return paused;
    return null;
}

function undoableBatch(paused: PausedTogether | null): ScheduleBulkPause | null {
    if (!paused || paused.isOver) return null;
    return paused.batch;
}

/** What this person paused together, as long as it can be undone and until they close the notice. */
export function usePausedTogether() {
    const [paused, setPaused] = useState<PausedTogether | null>(null);

    /** A read that began before the person paused or undid something answers with the old state. */
    const newestAction = useRef(0);

    const show = useCallback((batch: ScheduleBulkPause) => {
        newestAction.current += 1;
        setPaused({ batch, isOver: false });
    }, []);
    const close = useCallback(() => {
        newestAction.current += 1;
        setPaused(null);
    }, []);
    const endUndo = useCallback(() => {
        setPaused((current) => current && { ...current, isOver: true });
    }, []);

    const refresh = useCallback(async () => {
        const action = newestAction.current;
        const response = await getUndoableSchedulePause().catch(() => ({ ok: false as const }));
        const isOutdated = action !== newestAction.current;
        if (isOutdated || !response.ok) return;
        const { batch } = response;
        if (batch) {
            show(batch);
            return;
        }
        // Undone in another window: nothing is left to say. What ran out here stays until closed.
        setPaused(onlyIfOver);
    }, [show]);

    useEffect(() => {
        void refresh();
        const timer = window.setInterval(() => void refresh(), REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [refresh]);

    const open = undoableBatch(paused);
    useEffect(() => {
        if (!open) return;
        const timer = window.setTimeout(endUndo, Math.max(0, open.undoSecondsLeft) * 1000);
        return () => window.clearTimeout(timer);
    }, [open, endUndo]);

    return { paused, show, close, endUndo };
}
