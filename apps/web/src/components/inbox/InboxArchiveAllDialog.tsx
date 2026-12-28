'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    hasDecisionFilters,
    type InboxDecisionArchivePreview,
    type InboxDecisionArchiveResult,
    type InboxDecisionFilters,
} from '@/lib/api/inbox.shared';
import {
    archiveAllDecisionsAction,
    previewArchiveAllDecisionsAction,
} from '@/app/actions/dashboard/inbox';

interface InboxArchiveAllDialogProps {
    filters: InboxDecisionFilters;
    onClose: () => void;
    onArchived: (result: InboxDecisionArchiveResult) => void;
}

const NOTE = 'text-xs text-text-secondary dark:text-text-secondary-dark';

/**
 * "Archive all" of the open queue. It counts first and names the exact number;
 * what the person confirms is that list of decisions, so one that is raised
 * while the dialog is open stays in the queue. Mount it to open it: every
 * opening counts anew.
 */
export function InboxArchiveAllDialog({
    filters,
    onClose,
    onArchived,
}: InboxArchiveAllDialogProps) {
    const t = useTranslations('dashboard.inbox.decisions');
    const [preview, setPreview] = useState<InboxDecisionArchivePreview | null>(null);
    const [failed, setFailed] = useState(false);
    const [isArchiving, setIsArchiving] = useState(false);
    const requestRef = useRef(0);

    const count = useCallback(async () => {
        requestRef.current += 1;
        const request = requestRef.current;
        setPreview(null);
        setFailed(false);
        try {
            const next = await previewArchiveAllDecisionsAction(filters);
            if (request === requestRef.current) setPreview(next);
        } catch {
            if (request === requestRef.current) setFailed(true);
        }
    }, [filters]);

    useEffect(() => {
        void count();
        return () => {
            requestRef.current += 1;
        };
    }, [count]);

    const confirm = async () => {
        if (!preview || isArchiving) return;
        setIsArchiving(true);
        try {
            const result = await archiveAllDecisionsAction(preview.ids);
            onArchived(result);
            onClose();
        } catch {
            toast.error(t('archive.allFailed'));
        } finally {
            setIsArchiving(false);
        }
    };

    // Escape and an outside click close too: not while the request is on its way.
    const requestClose = () => {
        if (!isArchiving) onClose();
    };

    const amount = preview?.ids.length ?? 0;
    const total = preview?.total ?? 0;
    const isCapped = total > amount;

    return (
        <Dialog open onOpenChange={requestClose}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <div className="flex items-start gap-3">
                        <div className="shrink-0 w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
                            <Archive className="w-4 h-4 text-primary" />
                        </div>
                        <div className="min-w-0">
                            <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                                <ArchiveAllTitle amount={amount} total={total} />
                            </DialogTitle>
                            <DialogDescription>{t('archive.allBody')}</DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="space-y-2" aria-live="polite">
                    {!preview && !failed && (
                        <p className={`flex items-center gap-2 ${NOTE}`}>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {t('archive.allCounting')}
                        </p>
                    )}
                    {failed && (
                        <div
                            className="flex flex-wrap items-center gap-3 text-xs text-red-800 dark:text-red-300"
                            role="alert"
                            data-testid="archive-all-count-failed"
                        >
                            <p>{t('archive.allCountFailed')}</p>
                            <Button variant="secondary" size="sm" onClick={() => void count()}>
                                {t('error.retry')}
                            </Button>
                        </div>
                    )}
                    {preview && amount === 0 && (
                        <p className={NOTE} data-testid="archive-all-nothing">
                            {t('archive.allNothing')}
                        </p>
                    )}
                    {isCapped && (
                        <p className={NOTE} data-testid="archive-all-capped">
                            {t('archive.allCapped', { count: amount })}
                        </p>
                    )}
                    {amount > 0 && hasDecisionFilters(filters) && (
                        <p className={NOTE} data-testid="archive-all-filtered">
                            {t('archive.allFiltered')}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={requestClose}
                        disabled={isArchiving}
                    >
                        {t('archive.cancel')}
                    </Button>
                    {amount > 0 && (
                        <Button
                            size="sm"
                            onClick={() => void confirm()}
                            loading={isArchiving}
                            data-testid="confirm-archive-all"
                        >
                            {t('archive.allConfirm', { count: amount })}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function ArchiveAllTitle({ amount, total }: { amount: number; total: number }) {
    const t = useTranslations('dashboard.inbox.decisions');
    if (amount === 0) return t('archive.allTitle');
    if (total > amount) return t('archive.allTitleCapped', { count: amount, total });
    return t('archive.allTitleCount', { count: amount });
}
