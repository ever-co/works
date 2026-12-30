'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { leaveWork } from '@/app/actions/dashboard/members';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { announceWorkGone } from '@/components/works/work-gone';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

interface LeaveWorkDialogProps {
    workId: string;
    workName: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/**
 * Asks before a person takes themselves off a Work somebody shared with them. A refusal stays in
 * the dialog with its reason; on success they land on their list of Works.
 */
export function LeaveWorkDialog({ workId, workName, open, onOpenChange }: LeaveWorkDialogProps) {
    const t = useTranslations('dashboard.workDetail.leave');
    const router = useRouter();
    const [isLeaving, setIsLeaving] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);

    const changeOpen = (next: boolean) => {
        // Escape and outside clicks must not hide a request in flight.
        if (isLeaving) return;
        setRefusal(null);
        onOpenChange(next);
    };

    const leave = async () => {
        setIsLeaving(true);
        setRefusal(null);
        try {
            const result = await leaveWork(workId);
            if (result.status === 'success') {
                toast.success(t('success', { name: workName }));
                announceWorkGone(workId);
                onOpenChange(false);
                router.push(ROUTES.DASHBOARD_WORKS);
                return;
            }
            setRefusal(result.message || t('errors.failed'));
        } catch {
            setRefusal(t('errors.failed'));
        } finally {
            setIsLeaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={changeOpen}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                        {t('title', { name: workName })}
                    </DialogTitle>
                    <DialogDescription>{t('description')}</DialogDescription>
                </DialogHeader>

                {refusal && (
                    <p role="alert" className="text-sm text-danger">
                        {refusal}
                    </p>
                )}

                <DialogFooter>
                    <Button
                        variant="secondary"
                        onClick={() => changeOpen(false)}
                        disabled={isLeaving}
                    >
                        {t('cancel')}
                    </Button>
                    <Button
                        variant="danger"
                        onClick={leave}
                        loading={isLeaving}
                        data-testid="confirm-leave-work"
                    >
                        {t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
