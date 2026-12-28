'use client';

import { useEffect, useState } from 'react';
import { getFeedUnseenCount } from '@/app/actions/feed';

/** The cadence of the other counters in the dashboard. */
export const FEED_UNSEEN_POLL_INTERVAL_MS = 30_000;

/**
 * How many Live Feed entries are new, for a screen that does not show the
 * feed itself. While the feed is open it knows the count and sets it.
 */
export function useFeedUnseenCount(poll: boolean): [number | null, (count: number | null) => void] {
    const [count, setCount] = useState<number | null>(null);

    useEffect(() => {
        if (!poll) return;
        let cancelled = false;
        const load = async () => {
            if (document.hidden) return;
            const next = await getFeedUnseenCount().catch(() => null);
            if (!cancelled && next !== null) setCount(next);
        };
        void load();
        const timer = setInterval(() => void load(), FEED_UNSEEN_POLL_INTERVAL_MS);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [poll]);

    return [count, setCount];
}
