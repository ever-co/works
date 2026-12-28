'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ActionResult } from '@/app/actions/plugins';

export type LoadedList<T> =
    { state: 'loading' } | { state: 'failed' } | { state: 'ready'; items: T[] };

type LoadList<T> = (of: string) => Promise<ActionResult<T[]>>;

/** Loads the list of `of`, and again whenever `of` changes. Without it there is nothing to load yet. */
export function useLoadedList<T>(load: LoadList<T>, of: string | undefined) {
    const [list, setList] = useState<LoadedList<T>>({ state: 'loading' });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (of === undefined) return;
        let isCurrent = true;
        const take = (next: LoadedList<T>) => {
            if (isCurrent) setList(next);
        };
        take({ state: 'loading' });
        load(of).then(
            (result) => {
                if (result.success && result.data) take({ state: 'ready', items: result.data });
                else take({ state: 'failed' });
            },
            () => take({ state: 'failed' }),
        );
        return () => {
            isCurrent = false;
        };
    }, [load, of, attempt]);

    const retry = useCallback(() => setAttempt((count) => count + 1), []);
    return { list, retry };
}

export function itemsOf<T>(list: LoadedList<T>): T[] {
    if (list.state !== 'ready') return [];
    return list.items;
}
