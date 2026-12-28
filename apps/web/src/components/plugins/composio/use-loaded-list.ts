'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ActionResult } from '@/app/actions/plugins';

export type LoadedList<T> =
    { state: 'loading' } | { state: 'failed' } | { state: 'ready'; items: T[] };

export type LoadList<T> = () => Promise<ActionResult<T[]>>;

/** Loads a list again whenever `load` changes. Without `load` there is nothing to load yet. */
export function useLoadedList<T>(load: LoadList<T> | null) {
    const [list, setList] = useState<LoadedList<T>>({ state: 'loading' });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!load) return;
        let isCurrent = true;
        const take = (next: LoadedList<T>) => {
            if (isCurrent) setList(next);
        };
        take({ state: 'loading' });
        load().then(
            (result) => {
                if (result.success && result.data) take({ state: 'ready', items: result.data });
                else take({ state: 'failed' });
            },
            () => take({ state: 'failed' }),
        );
        return () => {
            isCurrent = false;
        };
    }, [load, attempt]);

    const retry = useCallback(() => setAttempt((count) => count + 1), []);
    return { list, retry };
}

export function itemsOf<T>(list: LoadedList<T>): T[] {
    if (list.state !== 'ready') return [];
    return list.items;
}
