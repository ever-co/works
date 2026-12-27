'use client';

import { useEffect } from 'react';
import { useLatestRef } from './use-latest-ref';

/**
 * Calls `tick` every `intervalMs` while the tab is visible, and at once when a
 * hidden tab comes back. A hidden tab reads nothing.
 */
export function useVisiblePoll(tick: () => void, intervalMs: number, enabled = true): void {
    const tickRef = useLatestRef(tick);

    useEffect(() => {
        if (!enabled) return;
        let timer: ReturnType<typeof setInterval> | null = null;

        const stop = () => {
            if (timer === null) return;
            clearInterval(timer);
            timer = null;
        };
        const start = () => {
            stop();
            timer = setInterval(() => tickRef.current(), intervalMs);
        };
        const onVisibility = () => {
            if (document.visibilityState !== 'visible') {
                stop();
                return;
            }
            tickRef.current();
            start();
        };

        if (document.visibilityState === 'visible') start();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            stop();
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [enabled, intervalMs, tickRef]);
}
