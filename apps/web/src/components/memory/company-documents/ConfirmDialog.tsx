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

interface ConfirmDialogProps {
    testId: string;
    title: string;
    body: string;
    confirmLabel: string;
    danger?: boolean;
    busy: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

/** Asks before a company document leaves every Work. */
export function ConfirmDialog({
    testId,
    title,
    body,
    confirmLabel,
    danger = false,
    busy,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    const cancel = () => {
        if (!busy) onCancel();
    };
    return (
        <Dialog open onOpenChange={cancel}>
            <DialogContent>
                <div data-testid={testId}>
                    <DialogHeader>
                        <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                            {title}
                        </DialogTitle>
                        <DialogDescription>{body}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={cancel}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant={danger ? 'danger' : 'primary'}
                            size="sm"
                            loading={busy}
                            disabled={busy}
                            onClick={onConfirm}
                            data-testid={`${testId}-confirm`}
                        >
                            {confirmLabel}
                        </Button>
                    </DialogFooter>
                </div>
            </DialogContent>
        </Dialog>
    );
}
