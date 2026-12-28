'use client';

import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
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
import { ItemRunRefusalNote } from './ItemRunRefusalNote';
import type { ItemPicturesProgress, ItemPicturesRun } from './use-item-pictures-run';

type ItemPicturesDialogProps = {
    workId: string;
    missingCount: number;
    run: ItemPicturesRun;
};

/** Takes the missing pictures of the items: what it does, how it goes and what came of it. */
export function ItemPicturesDialog({ workId, missingCount, run }: ItemPicturesDialogProps) {
    const t = useTranslations('dashboard.workDetail.items.pictures');
    const tRuns = useTranslations('dashboard.workDetail.items.runs');
    const { progress } = run;
    const isAsking = progress.name === 'idle' || progress.name === 'starting';
    const canStart = isAsking && missingCount > 0;
    const hasNewPictures = progress.name === 'ended' && progress.saved > 0;

    return (
        <Dialog open={run.isOpen} onOpenChange={(isOpen) => !isOpen && run.close()}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('title')}</DialogTitle>
                    <DialogDescription>{t('description')}</DialogDescription>
                </DialogHeader>

                {isAsking && missingCount === 0 && (
                    <p className="text-sm text-text dark:text-text-dark">{t('noneMissing')}</p>
                )}
                <PicturesProgressNote progress={progress} workId={workId} />

                <DialogFooter>
                    <Button variant="secondary" onClick={run.close}>
                        {tRuns('close')}
                    </Button>
                    {canStart && (
                        <Button
                            variant="primary"
                            onClick={() => void run.start()}
                            loading={progress.name === 'starting'}
                        >
                            {t('start', { count: missingCount })}
                        </Button>
                    )}
                    {hasNewPictures && (
                        <Button variant="primary" onClick={run.show}>
                            {t('show')}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function PicturesProgressNote({
    progress,
    workId,
}: {
    progress: ItemPicturesProgress;
    workId: string;
}) {
    const t = useTranslations('dashboard.workDetail.items.pictures');
    const tRuns = useTranslations('dashboard.workDetail.items.runs');
    const activityLink = (
        <Button variant="secondary" size="sm" href={ROUTES.DASHBOARD_WORK_ACTIVITY(workId)}>
            {tRuns('openActivity')}
        </Button>
    );

    if (progress.name === 'refused') {
        return <ItemRunRefusalNote refusal={progress.refusal} workId={workId} />;
    }
    if (progress.name === 'running') {
        return (
            <p
                role="status"
                className="flex items-start gap-2 text-sm text-text dark:text-text-dark"
            >
                <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                {t('running')}
            </p>
        );
    }
    if (progress.name === 'unwatched') {
        return (
            <div role="status" className="space-y-3 text-sm text-text dark:text-text-dark">
                <p>{tRuns('started')}</p>
                {activityLink}
            </div>
        );
    }
    if (progress.name === 'broken') {
        return (
            <div role="alert" className="space-y-3 text-sm text-text dark:text-text-dark">
                <p>{t('broken')}</p>
                {activityLink}
            </div>
        );
    }
    if (progress.name === 'ended') {
        return (
            <div role="status" className="space-y-1 text-sm text-text dark:text-text-dark">
                {progress.saved > 0 && <p>{t('saved', { count: progress.saved })}</p>}
                {progress.saved === 0 && <p>{t('noneSaved')}</p>}
                {progress.failed > 0 && <p>{t('failed', { count: progress.failed })}</p>}
                {progress.stoppedEarly && <p>{t('stoppedEarly')}</p>}
                {progress.mainError && (
                    <p
                        dir="auto"
                        className="break-words text-text-secondary dark:text-text-secondary-dark"
                    >
                        {progress.mainError}
                    </p>
                )}
            </div>
        );
    }
    return null;
}
