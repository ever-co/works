'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PublishedBoardDto } from '@ever-works/contracts/api';
import { previewSharedView } from '@/app/actions/shared-view';
import { PublishedBoard, PublishedBoardSkeleton } from '@/components/share/PublishedBoard';
import { PublishedShell } from '@/components/share/PublishedShell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

/** An owner who has not turned sharing on yet must not take the preview for a public page. */
function bannerKey(isOn: boolean): 'on' | 'off' {
    if (isOn) return 'on';
    return 'off';
}

function PreviewBanner({ isOn, onClose }: { isOn: boolean; onClose: () => void }) {
    const t = useTranslations('dashboard.sharing.previewBanner');
    const tUi = useTranslations('common.ui');

    return (
        // The dark tint lets half the page through, so an opaque layer lies under it.
        <div className="sticky top-0 z-20 border-b border-border dark:border-border-dark bg-background dark:bg-background-dark">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-surface-secondary dark:bg-surface-secondary-dark px-4 py-3 sm:px-6">
                <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                    {t(bannerKey(isOn))}
                </DialogTitle>
                <Button size="sm" variant="secondary" onClick={onClose}>
                    {tUi('close')}
                </Button>
            </div>
        </div>
    );
}

function PreviewError({ text, onRetry }: { text: string; onRetry: () => void }) {
    const t = useTranslations('dashboard.sharing');

    return (
        <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-lg border border-danger/20 bg-danger/10 p-4 text-sm text-danger"
        >
            <p>{text}</p>
            <Button size="sm" variant="secondary" onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    );
}

interface SharingPreviewProps {
    organizationId: string;
    /** Sharing is on, so visitors can see this now. */
    isOn: boolean;
    onClose: () => void;
}

/** The published page with the owner's own reading of it: it counts no visit and needs no link. */
export function SharingPreview({ organizationId, isOn, onClose }: SharingPreviewProps) {
    const answerOf = useAnswerOf();
    const [board, setBoard] = useState<PublishedBoardDto | null>(null);
    const [error, setError] = useState<string | null>(null);

    const read = useCallback(async () => {
        setError(null);
        const answer = await answerOf(previewSharedView(organizationId), { canRepeat: true });
        if (answer.success) setBoard(answer.data);
        else setError(answer.error);
    }, [answerOf, organizationId]);

    useEffect(() => {
        void read();
    }, [read]);

    const isReading = board === null && error === null;

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent className="max-w-none overflow-clip p-0">
                <PublishedShell
                    workspaceName={board?.workspaceName ?? ''}
                    banner={<PreviewBanner isOn={isOn} onClose={onClose} />}
                >
                    {isReading && <PublishedBoardSkeleton />}
                    {error && <PreviewError text={error} onRetry={() => void read()} />}
                    {board && <PublishedBoard board={board} now={Date.parse(board.generatedAt)} />}
                </PublishedShell>
            </DialogContent>
        </Dialog>
    );
}
