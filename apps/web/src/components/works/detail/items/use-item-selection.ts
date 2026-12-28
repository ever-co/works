'use client';

import { useCallback, useMemo, useState } from 'react';
import type { ItemData } from '@/lib/api/types-only';

export type ItemSelection = {
    isSelecting: boolean;
    slugs: ReadonlySet<string>;
    start: () => void;
    stop: () => void;
    toggle: (slug: string) => void;
    select: (slugs: readonly string[]) => void;
    drop: (slugs: readonly string[]) => void;
    clear: () => void;
};

const NOTHING: ReadonlySet<string> = new Set();

/** The items somebody picked in the list, to change them together. */
export function useItemSelection(): ItemSelection {
    const [isSelecting, setIsSelecting] = useState(false);
    const [slugs, setSlugs] = useState<ReadonlySet<string>>(NOTHING);

    const start = useCallback(() => setIsSelecting(true), []);
    const clear = useCallback(() => setSlugs(NOTHING), []);
    const stop = useCallback(() => {
        setIsSelecting(false);
        setSlugs(NOTHING);
    }, []);
    const select = useCallback((picked: readonly string[]) => setSlugs(new Set(picked)), []);
    const drop = useCallback((dropped: readonly string[]) => {
        setSlugs((previous) => {
            const next = new Set(previous);
            dropped.forEach((slug) => next.delete(slug));
            return next;
        });
    }, []);
    const toggle = useCallback((slug: string) => {
        setSlugs((previous) => {
            const next = new Set(previous);
            if (!next.delete(slug)) {
                next.add(slug);
            }
            return next;
        });
    }, []);

    return useMemo(
        () => ({ isSelecting, slugs, start, stop, toggle, select, drop, clear }),
        [isSelecting, slugs, start, stop, toggle, select, drop, clear],
    );
}

/** The slugs of items that have one: an item without a slug cannot be addressed. */
export function slugsOf(items: readonly ItemData[]): string[] {
    return items.map((item) => item.slug).filter((slug): slug is string => Boolean(slug));
}
