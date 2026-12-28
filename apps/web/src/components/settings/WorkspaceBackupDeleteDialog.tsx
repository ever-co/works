'use client';

import { useState } from 'react';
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
import type { BackupCallResult } from './useWorkspaceBackup';

interface WorkspaceBackupDeleteDialogProps {
    open: boolean;
    onClose: () => void;
    onDelete: () => Promise<BackupCallResult<null>>;
}

export function WorkspaceBackupDeleteDialog({
    open,
    onClose,
    onDelete,
}: WorkspaceBackupDeleteDialogProps) {
    const t = useTranslations('dashboard.settings.data.backup');
    const [isDeleting, setIsDeleting] = useState(false);

    const confirm = async () => {
        setIsDeleting(true);
        const result = await onDelete();
        setIsDeleting(false);
        if (!result.ok) {
            toast.error(t('errors.deleteFailed'));
            return;
        }
        toast.success(t('deleted'));
        onClose();
    };

    const requestClose = () => {
        if (!isDeleting) onClose();
    };

    return (
        <Dialog open={open} onOpenChange={requestClose}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                        {t('deleteConfirmTitle')}
                    </DialogTitle>
                    <DialogDescription>{t('deleteConfirmBody')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={requestClose}
                        disabled={isDeleting}
                    >
                        {t('cancelButton')}
                    </Button>
                    <Button variant="danger" size="sm" onClick={confirm} loading={isDeleting}>
                        {t('deleteConfirmAction')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
