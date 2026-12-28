'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
    startItemLinks,
    type ItemRunRefusal,
    type ItemRunStart,
} from '@/app/actions/dashboard/item-runs';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { ROUTES } from '@/lib/constants';
import type { ItemsToLink } from './item-run-counts';
import { ItemRunRefusalNote } from './ItemRunRefusalNote';
import { useTellRunRefusal } from './use-tell-run-refusal';

type LinksMode = 'missing' | 'all';

type LinksProgress =
    | { name: 'asking' }
    | { name: 'starting' }
    | { name: 'started' }
    | { name: 'refused'; refusal: ItemRunRefusal };

type ItemLinksDialogProps = {
    workId: string;
    counts: ItemsToLink;
    onClose: () => void;
};

async function askToStart(workId: string, mode: LinksMode): Promise<ItemRunStart> {
    try {
        return await startItemLinks(workId, mode);
    } catch (error) {
        console.error('Finding item links did not start:', error);
        return { started: false, refusal: { reason: 'other', message: '' } };
    }
}

/** Finds the links between the items of a Work: which items it reads, and that it costs AI credits. */
export function ItemLinksDialog({ workId, counts, onClose }: ItemLinksDialogProps) {
    const t = useTranslations('dashboard.workDetail.items.links');
    const tRuns = useTranslations('dashboard.workDetail.items.runs');
    const [mode, setMode] = useState<LinksMode>('missing');
    const [progress, setProgress] = useState<LinksProgress>({ name: 'asking' });
    const tellRefusal = useTellRunRefusal();
    const isClosed = useRef(false);

    useEffect(() => {
        isClosed.current = false;
        return () => {
            isClosed.current = true;
        };
    }, []);

    const countOfMode = { missing: counts.withoutLinks, all: counts.all };
    const chosenCount = countOfMode[mode];
    const isStarting = progress.name === 'starting';
    const isAsking = progress.name === 'asking' || isStarting;

    const handleStart = async () => {
        setProgress({ name: 'starting' });
        const answer = await askToStart(workId, mode);
        if (answer.started) {
            setProgress({ name: 'started' });
            return;
        }
        if (isClosed.current) {
            tellRefusal(answer.refusal);
            return;
        }
        setProgress({ name: 'refused', refusal: answer.refusal });
    };

    return (
        <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('title')}</DialogTitle>
                    <DialogDescription>{t('description')}</DialogDescription>
                </DialogHeader>

                {isAsking && (
                    <fieldset disabled={isStarting} className="space-y-2">
                        <legend className="mb-2 text-sm font-medium text-text dark:text-text-dark">
                            {t('which')}
                        </legend>
                        <LinksChoice
                            label={t('onlyMissing', { count: counts.withoutLinks })}
                            isChosen={mode === 'missing'}
                            onChoose={() => setMode('missing')}
                        />
                        <LinksChoice
                            label={t('all', { count: counts.all })}
                            isChosen={mode === 'all'}
                            onChoose={() => setMode('all')}
                        />
                        <p className="pt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                            {t('credits')}
                        </p>
                    </fieldset>
                )}
                {progress.name === 'started' && (
                    <div role="status" className="space-y-3 text-sm text-text dark:text-text-dark">
                        <p>{tRuns('started')}</p>
                        <Button
                            variant="secondary"
                            size="sm"
                            href={ROUTES.DASHBOARD_WORK_ACTIVITY(workId)}
                        >
                            {tRuns('openActivity')}
                        </Button>
                    </div>
                )}
                {progress.name === 'refused' && (
                    <ItemRunRefusalNote refusal={progress.refusal} workId={workId} />
                )}

                <DialogFooter>
                    <Button variant="secondary" onClick={onClose}>
                        {tRuns('close')}
                    </Button>
                    {isAsking && (
                        <Button
                            variant="primary"
                            onClick={() => void handleStart()}
                            loading={isStarting}
                            disabled={chosenCount === 0}
                        >
                            {t('start', { count: chosenCount })}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function LinksChoice({
    label,
    isChosen,
    onChoose,
}: {
    label: string;
    isChosen: boolean;
    onChoose: () => void;
}) {
    return (
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-text has-checked:border-text has-focus-visible:ring-2 has-focus-visible:ring-primary/30 dark:border-border-dark dark:text-text-dark dark:has-checked:border-text-dark">
            <input
                type="radio"
                name="item-links-mode"
                checked={isChosen}
                onChange={onChoose}
                className="shrink-0"
            />
            {label}
        </label>
    );
}
