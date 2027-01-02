'use client';

import { useState } from 'react';
import { Loader2, Star, StarOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { changeItemsTogether } from '@/app/actions/dashboard/items';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { BulkItemsChange, BulkItemsFailure, ItemData } from '@/lib/api/types-only';
import { runBulkItems } from './bulk-items-run';
import { useItemsContext } from './ItemsContext';
import { slugsOf, type ItemSelection } from './use-item-selection';

type BulkItemsBarProps = {
    items: ItemData[];
    /** The items the search and the category filter leave in the list. */
    shownItems: ItemData[];
    selection: ItemSelection;
    onDeleted: (slugs: readonly string[]) => void;
    onFeatured: (slugs: readonly string[], featured: boolean) => void;
};

type Progress = { done: number; total: number };

/** A failure with the name of its item, which the list may not hold any more. */
type NamedFailure = BulkItemsFailure & { name: string };

const REASONS_IN_NOTE = 3;

/** The first reasons for the note over the page, whose title says how many items failed. */
function firstReasons(failures: readonly NamedFailure[]): string {
    const reasons = failures.map((failure) => `${failure.name}: ${failure.message}`);
    return reasons.slice(0, REASONS_IN_NOTE).join('; ');
}

const DONE_TEXTS = {
    delete: 'deleted',
    feature: 'featured',
    unfeature: 'unfeatured',
} as const satisfies Record<BulkItemsChange, string>;

/** The bar over the list while several items are picked: how many there are, and what to do with them. */
export function BulkItemsBar({
    items,
    shownItems,
    selection,
    onDeleted,
    onFeatured,
}: BulkItemsBarProps) {
    const t = useTranslations('dashboard.workDetail.items.selectSeveral');
    const tItems = useTranslations('dashboard.workDetail.items');
    const { workId } = useItemsContext();
    const [progress, setProgress] = useState<Progress | null>(null);
    const [failures, setFailures] = useState<NamedFailure[]>([]);
    const [asksToDelete, setAsksToDelete] = useState(false);

    const picked = items.filter((item) => selection.slugs.has(item.slug ?? ''));
    const toFeature = picked.filter((item) => !item.featured);
    const toUnfeature = picked.filter((item) => item.featured);
    const shownSlugs = slugsOf(shownItems);
    const isRunning = progress !== null;
    // The note says that these items are still selected
    const failuresPicked = failures.filter((failure) => selection.slugs.has(failure.item_slug));

    const change = async (kind: BulkItemsChange, changedItems: ItemData[]) => {
        const slugs = slugsOf(changedItems);
        const pickedBefore = slugsOf(picked);
        const names = new Map(changedItems.map((item) => [item.slug, item.name] as const));
        let done = 0;
        setFailures([]);
        setProgress({ done, total: slugs.length });

        const failed = await runBulkItems({
            slugs,
            call: (group) => changeItemsTogether(workId, kind, group),
            noAnswerText: tItems('updateError'),
            onGroupDone: (group, changed) => {
                done += group.length;
                setProgress({ done, total: slugs.length });
                if (kind === 'delete') {
                    onDeleted(changed);
                } else {
                    onFeatured(changed, kind === 'feature');
                }
            },
        });

        setProgress(null);
        const namedFailures = failed.map((failure) => ({
            ...failure,
            name: names.get(failure.item_slug) ?? failure.item_slug,
        }));
        setFailures(namedFailures);
        const failedSlugs = new Set(failed.map((failure) => failure.item_slug));
        selection.drop(pickedBefore.filter((slug) => !failedSlugs.has(slug)));
        const count = slugs.length - failed.length;
        if (count > 0) {
            toast.success(t(DONE_TEXTS[kind], { count }));
        }
        // The bar is gone when somebody opened another tab meanwhile, this note is not
        if (failed.length > 0) {
            const description = firstReasons(namedFailures);
            toast.error(t('notChanged', { count: failed.length }), { description });
        }
    };

    const handleDelete = () => {
        setAsksToDelete(false);
        void change('delete', picked);
    };

    return (
        <div className="sticky top-0 z-20 space-y-3 rounded-xl border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
                <p
                    aria-live="polite"
                    className="me-auto text-sm font-medium text-text dark:text-text-dark"
                >
                    {t('selected', { count: picked.length })}
                </p>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => selection.select(shownSlugs)}
                    disabled={isRunning || shownSlugs.length === 0}
                >
                    {t('selectShown', { count: shownSlugs.length })}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={selection.clear}
                    disabled={isRunning || picked.length === 0}
                >
                    {t('clear')}
                </Button>
                <Button variant="ghost" size="sm" onClick={selection.stop} disabled={isRunning}>
                    {t('stop')}
                </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void change('feature', toFeature)}
                    disabled={isRunning || toFeature.length === 0}
                >
                    <Star className="w-4 h-4" />
                    {t('feature')}
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void change('unfeature', toUnfeature)}
                    disabled={isRunning || toUnfeature.length === 0}
                >
                    <StarOff className="w-4 h-4" />
                    {t('unfeature')}
                </Button>
                <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setAsksToDelete(true)}
                    disabled={isRunning || picked.length === 0}
                >
                    <Trash2 className="w-4 h-4" />
                    {tItems('delete')}
                </Button>
            </div>

            {progress && (
                <p
                    role="status"
                    className="flex items-center gap-2 text-sm text-text-secondary dark:text-text-secondary-dark"
                >
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    {t('running', progress)}
                </p>
            )}

            {failuresPicked.length > 0 && (
                <div role="alert" className="text-sm">
                    <p className="font-medium text-danger">
                        {t('failed', { count: failuresPicked.length })}
                    </p>
                    <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-text-secondary dark:text-text-secondary-dark">
                        {failuresPicked.map((failure) => (
                            <li key={failure.item_slug} dir="auto" className="break-words">
                                {failure.name}: {failure.message}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <Dialog open={asksToDelete} onOpenChange={setAsksToDelete}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{t('deleteTitle', { count: picked.length })}</DialogTitle>
                        <DialogDescription>{t('deleteDescription')}</DialogDescription>
                    </DialogHeader>
                    {/* The height cuts the ninth name in half, so a longer list looks longer */}
                    <ul className="max-h-51 space-y-1 overflow-y-auto text-sm text-text dark:text-text-dark">
                        {picked.map((item) => (
                            <li key={item.slug} dir="auto" className="truncate">
                                {item.name}
                            </li>
                        ))}
                    </ul>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setAsksToDelete(false)}>
                            {tItems('addModal.cancel')}
                        </Button>
                        <Button variant="danger" onClick={handleDelete}>
                            {t('deleteConfirm', { count: picked.length })}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
