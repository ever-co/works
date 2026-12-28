'use client';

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

export function LeaveDialog({
    isOpen,
    body,
    onStay,
    onLeave,
}: {
    isOpen: boolean;
    /** What is not saved, for a screen other than the home page's. */
    body?: string;
    onStay: () => void;
    onLeave: () => void;
}) {
    const t = useTranslations('dashboard.workDetail.homePage.leave');
    return (
        <Dialog open={isOpen} onOpenChange={onStay}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('title')}</DialogTitle>
                    <DialogDescription>{body ?? t('body')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="ghost" onClick={onLeave}>
                        {t('leave')}
                    </Button>
                    <Button onClick={onStay}>{t('stay')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Somebody else saved the copy in between: nothing was written, and nobody's text is lost. */
export function ConflictDialog({
    isOpen,
    isLoading,
    onClose,
    onCopyMine,
    onLoadTheirs,
}: {
    isOpen: boolean;
    isLoading: boolean;
    onClose: () => void;
    onCopyMine: () => void;
    onLoadTheirs: () => void;
}) {
    const t = useTranslations('dashboard.workDetail.homePage.conflict');
    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t('title')}</DialogTitle>
                    <DialogDescription>{t('body')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        {t('keepEditing')}
                    </Button>
                    <Button variant="secondary" onClick={onCopyMine}>
                        {t('copyMine')}
                    </Button>
                    <Button onClick={onLoadTheirs} loading={isLoading} disabled={isLoading}>
                        {t('loadTheirs')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
