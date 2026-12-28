'use client';

import { useOptimistic, useTransition, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { HomeHideableBlockId } from '@ever-works/contracts';
import {
    updateHomePreferencesAction,
    type HiddenHomeBlocksChange,
} from '@/app/actions/dashboard/home-preferences';
import { HomeBlocksContext, useHomeBlockNames } from './home-blocks';

const NONE_HIDDEN: readonly HomeHideableBlockId[] = [];

interface HomeBlocksProviderProps {
    /** Null when the choice could not be read. Nothing is offered then: saving would overwrite it. */
    hiddenBlocks: readonly HomeHideableBlockId[] | null;
    children: ReactNode;
}

/**
 * Home (AW-19) — the blocks a person has hidden, for everything on the page.
 *
 * A choice applies at once and is saved behind it. The save re-renders the page,
 * which then no longer reads a hidden block and reads a shown one again. When
 * the save fails, the page returns to what is stored and says so.
 */
export function HomeBlocksProvider({ hiddenBlocks, children }: HomeBlocksProviderProps) {
    const t = useTranslations('dashboard.home.hideBlocks');
    const names = useHomeBlockNames();
    const [, startTransition] = useTransition();
    const [hidden, setHiddenNow] = useOptimistic(hiddenBlocks ?? NONE_HIDDEN);

    const save = (
        hiddenNow: HomeHideableBlockId[],
        change: HiddenHomeBlocksChange,
        savedMessage?: string,
    ) => {
        startTransition(async () => {
            setHiddenNow(hiddenNow);
            const saved = await updateHomePreferencesAction(change).catch(() => false);
            if (!saved) {
                toast.error(t('failed'));
                return;
            }
            if (savedMessage) toast.success(savedMessage);
        });
    };

    const hide = (blockId: HomeHideableBlockId) => {
        const message = t('hidden', { block: names[blockId] });
        save([...hidden, blockId], { hide: [blockId] }, message);
    };

    const show = (blockIds: readonly HomeHideableBlockId[]) => {
        const stillHidden = hidden.filter((id) => !blockIds.includes(id));
        save(stillHidden, { show: blockIds });
    };

    const blocks = hiddenBlocks ? { hidden, hide, show } : null;
    return <HomeBlocksContext value={blocks}>{children}</HomeBlocksContext>;
}
