'use client';

import { useRef, useState } from 'react';
import type { CostsWindowDays } from '@/lib/api/costs.shared';
import { breakdownUrl, type BreakdownQuery, type BreakdownSection } from './breakdown.shared';

async function readSection<T>(section: BreakdownSection, query: BreakdownQuery): Promise<T> {
    // eslint-disable-next-line no-restricted-syntax -- EW-790 ok
    const response = await fetch(breakdownUrl(section, query), {
        method: 'GET',
        cache: 'no-store',
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as T;
}

/** Numbers of another window are never shown under the chosen one. */
function ofWindow<T extends { windowDays: CostsWindowDays }>(
    data: T | null,
    windowDays: CostsWindowDays,
): T | null {
    if (data?.windowDays !== windowDays) return null;
    return data;
}

export interface BreakdownSectionState<T> {
    data: T | null;
    loading: boolean;
    failed: boolean;
    load: (query: BreakdownQuery) => Promise<void>;
    /** Repeats the last request, so a failed "See all" asks for all rows again. */
    retry: () => Promise<void>;
}

/**
 * One panel of the Breakdown tab, read on its own: a panel that fails says so and is retried alone,
 * and the others keep what they show.
 */
export function useBreakdownSection<T extends { windowDays: CostsWindowDays }>(
    section: BreakdownSection,
    windowDays: CostsWindowDays,
    initial: T | null,
): BreakdownSectionState<T> {
    const [data, setData] = useState<T | null>(initial);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(initial === null);
    const lastQuery = useRef<BreakdownQuery>({ windowDays });
    const latestRequest = useRef(0);

    const load = async (query: BreakdownQuery) => {
        const request = latestRequest.current + 1;
        latestRequest.current = request;
        lastQuery.current = query;
        setLoading(true);
        setFailed(false);

        const fresh = await readSection<T>(section, query).catch((): null => null);
        // A slower answer for the window before this one must not replace the newer one.
        if (latestRequest.current !== request) {
            return;
        }
        if (fresh) {
            setData(fresh);
        }
        setFailed(fresh === null);
        setLoading(false);
    };

    return {
        data: ofWindow(data, windowDays),
        loading,
        failed,
        load,
        retry: () => load(lastQuery.current),
    };
}
