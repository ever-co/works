'use client';

import { createContext, use } from 'react';
import { useTranslations } from 'next-intl';
import type { HomeHideableBlockId } from '@ever-works/contracts';

/** What Home hides for this person, and how to change it. */
export interface HomeBlocks {
    hidden: readonly HomeHideableBlockId[];
    hide: (blockId: HomeHideableBlockId) => void;
    show: (blockIds: readonly HomeHideableBlockId[]) => void;
}

export const HomeBlocksContext = createContext<HomeBlocks | null>(null);

/** Null where nothing can be hidden: outside Home, or when the person's choice could not be read. */
export function useHomeBlocks(): HomeBlocks | null {
    return use(HomeBlocksContext);
}

/** The name each block carries as its own heading, for the places that speak about a block. */
export function useHomeBlockNames(): Record<HomeHideableBlockId, string> {
    const t = useTranslations('dashboard.home');
    const tToday = useTranslations('dashboard.soon');
    return {
        needsYou: t('needsYou.title'),
        workingNow: t('workingNow.heading'),
        today: tToday('todayTitle'),
        thisWeek: t('thisWeek.title'),
        recentActivity: t('recentActivity.title'),
    };
}
