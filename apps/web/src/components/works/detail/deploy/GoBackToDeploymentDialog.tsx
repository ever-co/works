'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { goBackToDeployment } from '@/app/actions/dashboard/deploy';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

interface GoBackToDeploymentDialogProps {
    workId: string;
    deploymentId: string;
    /** When the version went online, as the history writes it. */
    dateText: string;
    version: string;
    onClose: () => void;
}

export function GoBackToDeploymentDialog({
    workId,
    deploymentId,
    dateText,
    version,
    onClose,
}: GoBackToDeploymentDialogProps) {
    const t = useTranslations('dashboard.workDetail.deploy.history.goBack');
    const [error, setError] = useState<string | null>(null);
    const [isStarting, startGoingBack] = useTransition();

    const goBack = () => {
        setError(null);
        startGoingBack(async () => {
            const result = await goBackToDeployment(workId, deploymentId).catch(() => null);
            if (result?.success) {
                onClose();
                return;
            }
            setError(result?.error ?? t('noAnswer'));
        });
    };

    const closeUnlessStarting = () => {
        if (!isStarting) onClose();
    };

    return (
        <Dialog open onOpenChange={closeUnlessStarting}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <DialogDescription>{t('what', { date: dateText })}</DialogDescription>
                </DialogHeader>
                <div className="space-y-2 text-sm text-text-secondary dark:text-text-secondary-dark">
                    <p>{t('next')}</p>
                    <p>{t('version', { version })}</p>
                </div>
                {error && (
                    <p role="alert" className="text-sm text-danger">
                        {error}
                    </p>
                )}
                <DialogFooter>
                    <Button variant="secondary" size="sm" onClick={onClose} disabled={isStarting}>
                        {t('cancel')}
                    </Button>
                    <Button size="sm" onClick={goBack} loading={isStarting} disabled={isStarting}>
                        {t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
