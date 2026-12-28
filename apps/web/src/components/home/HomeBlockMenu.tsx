'use client';

import { EyeOff, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { isHideableHomeBlockId, type HomeHideableBlockId } from '@ever-works/contracts';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useHomeBlockNames, useHomeBlocks } from './home-blocks';

/** The small menu in a block's heading row. Nothing for a block that cannot be hidden. */
export function HomeBlockMenu({ blockId }: { blockId: string }) {
    const blocks = useHomeBlocks();
    if (!blocks || !isHideableHomeBlockId(blockId)) return null;
    return <HideBlockMenu blockId={blockId} onHide={() => blocks.hide(blockId)} />;
}

function HideBlockMenu({ blockId, onHide }: { blockId: HomeHideableBlockId; onHide: () => void }) {
    const t = useTranslations('dashboard.home.hideBlocks');
    const names = useHomeBlockNames();

    return (
        // The negative margins let the 28px target sit in the heading row without making it taller.
        <div className="-my-1.5 -me-1.5 shrink-0" data-testid={`home-block-${blockId}-menu`}>
            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label={t('options', { block: names[blockId] })}
                    className="h-7 w-7 rounded-md text-text-muted hover:bg-surface-secondary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-muted-dark dark:hover:bg-white/6 dark:hover:text-text-dark"
                >
                    <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem
                        onClick={onHide}
                        className="gap-2 text-text dark:text-text-dark"
                    >
                        <EyeOff aria-hidden="true" className="h-4 w-4" />
                        {t('hide')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
