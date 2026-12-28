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
import { QUESTION_LOOKS, type SharingQuestion } from './sharing-questions';

interface SharingQuestionDialogProps {
    question: SharingQuestion;
    /** Turning sharing on again brings an older link back to life, which the dialog then says. */
    hasOlderLink: boolean;
    isSaving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export function SharingQuestionDialog({
    question,
    hasOlderLink,
    isSaving,
    onConfirm,
    onCancel,
}: SharingQuestionDialogProps) {
    const t = useTranslations('dashboard.sharing');
    const look = QUESTION_LOOKS[question];
    const bringsLinkBack = question === 'turnOn' && hasOlderLink;

    return (
        <Dialog open onOpenChange={onCancel}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                        {t(`questions.${question}.title`)}
                    </DialogTitle>
                    <DialogDescription>{t(`questions.${question}.body`)}</DialogDescription>
                </DialogHeader>
                {bringsLinkBack && (
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('questions.turnOn.olderLink')}
                    </p>
                )}
                <DialogFooter>
                    <Button variant="secondary" disabled={isSaving} onClick={onCancel}>
                        {t('cancel')}
                    </Button>
                    <Button
                        variant={look.variant}
                        loading={isSaving}
                        onClick={onConfirm}
                        data-testid="sharing-confirm"
                    >
                        {t(look.actionKey)}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
