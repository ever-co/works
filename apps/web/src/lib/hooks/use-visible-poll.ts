'use client';

import { useEffect, useRef } from 'react';
import { useLatestRef } from './use-latest-ref';

/**
 * Calls `tick` every `intervalMs` while the tab is visible, and at once when a
 * hidden tab comes back. A hidden tab reads nothing, and a tick waits for the
 * one before it, so a slow server never gets a pile of requests.
 */
export function useVisiblePoll(
    tick: () => Promise<void>,
    intervalMs: number,
    enabled = true,
): void {
    const tickRef = useLatestRef(tick);
    const isTicking = useRef(false);

    useEffect(() => {
        if (!enabled) return;
        let timer: ReturnType<typeof setInterval> | null = null;

        const runTick = async () => {
            if (isTicking.current) return;
            isTicking.current = true;
            try {
                await tickRef.current();
            } finally {
                isTicking.current = false;
            }
        };
        const stop = () => {
            if (timer === null) return;
            clearInterval(timer);
            timer = null;
        };
        const start = () => {
            stop();
            timer = setInterval(() => void runTick(), intervalMs);
        };
        const onVisibility = () => {
            if (document.visibilityState !== 'visible') {
                stop();
                return;
            }
            void runTick();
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
