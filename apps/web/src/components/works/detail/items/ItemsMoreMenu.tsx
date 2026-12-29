'use client';

import { useState } from 'react';
import { ImagePlus, Link2, Loader2, MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ItemData } from '@/lib/api/types-only';
import { countItemsToLink, countItemsWithoutPicture } from './item-run-counts';
import { ItemLinksDialog } from './ItemLinksDialog';
import { ItemPicturesDialog } from './ItemPicturesDialog';
import type { ItemPicturesRun } from './use-item-pictures-run';

type ItemsMoreMenuProps = {
    workId: string;
    items: readonly ItemData[];
    picturesRun: ItemPicturesRun;
};

/** What an editor can have done for all the items at once. */
export function ItemsMoreMenu({ workId, items, picturesRun }: ItemsMoreMenuProps) {
    const t = useTranslations('dashboard.workDetail.items');
    const [asksForLinks, setAsksForLinks] = useState(false);

    if (items.length === 0) {
        return null;
    }

    const missingPictures = countItemsWithoutPicture(items);
    const isGettingPictures = picturesRun.progress.name === 'running';
    let picturesLabel = t('pictures.title');
    if (isGettingPictures) {
        picturesLabel = t('pictures.menuRunning');
    } else if (missingPictures > 0) {
        picturesLabel = t('pictures.start', { count: missingPictures });
    }

    return (
        <>
            {/* The menu takes the whole width of a flex row without this span. */}
            <span className="inline-flex">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="secondary"
                            className="inline-flex items-center gap-2 whitespace-nowrap text-sm"
                        >
                            {isGettingPictures ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            )}
                            {t('runs.more')}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={picturesRun.open}>
                            <ImagePlus className="me-2 h-4 w-4" aria-hidden="true" />
                            {picturesLabel}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setAsksForLinks(true)}>
                            <Link2 className="me-2 h-4 w-4" aria-hidden="true" />
                            {t('links.title')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </span>

            <ItemPicturesDialog workId={workId} missingCount={missingPictures} run={picturesRun} />
            {asksForLinks && (
                <ItemLinksDialog
                    workId={workId}
                    counts={countItemsToLink(items)}
                    onClose={() => setAsksForLinks(false)}
                />
            )}
        </>
    );
}
