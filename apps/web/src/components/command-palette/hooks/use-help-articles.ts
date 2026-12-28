'use client';

import { useEffect, useState } from 'react';
import type { HelpArticleMeta } from '@/lib/help/help-types';

const NONE: readonly HelpArticleMeta[] = [];

/**
 * The manual's index, loaded the first time the palette opens. Until then, and when it cannot be
 * loaded, the palette works without its Help group.
 */
export function useHelpArticles(isOpen: boolean): readonly HelpArticleMeta[] {
    const [articles, setArticles] = useState(NONE);
    const isNeeded = isOpen && articles === NONE;

    useEffect(() => {
        if (!isNeeded) return undefined;
        let isCurrent = true;
        import('@/lib/help/help-target').then(
            ({ getHelpArticles }) => {
                if (isCurrent) setArticles(getHelpArticles());
            },
            () => undefined,
        );
        return () => {
            isCurrent = false;
        };
    }, [isNeeded]);

    return articles;
}
