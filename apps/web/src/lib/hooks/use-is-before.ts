'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** A timer may fire a moment early, and nothing would ask a second time. */
const TIMER_SLACK_MS = 50;

const nothingToStop = () => undefined;

/**
 * Whether a moment (epoch milliseconds) is still ahead; turns false by itself when it comes.
 * False on the server, so the first paint does not depend on whose clock runs ahead.
 */
export function useIsBefore(moment: number): boolean {
    const subscribe = useCallback(
        (notify: () => void) => {
            const left = moment - Date.now();
            if (!(left > 0)) return nothingToStop;
            const timer = setTimeout(notify, left + TIMER_SLACK_MS);
            return () => clearTimeout(timer);
        },
        [moment],
    );
    return useSyncExternalStore(
        subscribe,
        () => Date.now() < moment,
        () => false,
    );
}
