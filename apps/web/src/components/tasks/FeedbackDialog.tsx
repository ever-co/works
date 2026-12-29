'use client';

import type { FormEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

/** The API's cap for one feedback. */
const MAX_FEEDBACK_LENGTH = 8000;
/** A run is given each feedback cut to this many bytes (`REVIEW_FEEDBACK_ITEM_MAX_BYTES`). */
const MAX_BYTES_A_RUN_READS = 4 * 1024;

function isLongerThanARunReads(text: string): boolean {
    return new TextEncoder().encode(text).length > MAX_BYTES_A_RUN_READS;
}

/**
 * The window that asks what should change in the work on a Task. The text belongs to the caller,
 * so closing keeps it.
 */
export function FeedbackDialog({
    title,
    hint,
    action,
    testId,
    feedback,
    sending,
    error,
    onFeedbackChange,
    onClose,
    onSend,
    children,
}: {
    title: string;
    hint: string;
    /** The label of the button that sends the text. */
    action: string;
    testId: string;
    feedback: string;
    sending: boolean;
    error: string | null;
    onFeedbackChange: (feedback: string) => void;
    onClose: () => void;
    onSend: () => void;
    /** Choices below the text. */
    children?: ReactNode;
}) {
    const t = useTranslations('dashboard.tasksPage.sendBack');
    const text = feedback.trim();

    const close = () => {
        if (!sending) onClose();
    };

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        onSend();
    };

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent className="max-w-md">
                <DialogClose onClose={close} />
                <DialogHeader>
                    <DialogTitle className="pe-6 text-base font-semibold text-text dark:text-text-dark">
                        {title}
                    </DialogTitle>
                    <DialogDescription>{hint}</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit}>
                    <Textarea
                        label={t('feedback')}
                        value={feedback}
                        onChange={(event) => onFeedbackChange(event.target.value)}
                        helperText={isLongerThanARunReads(text) ? t('tooLong') : undefined}
                        maxLength={MAX_FEEDBACK_LENGTH}
                        readOnly={sending}
                        rows={6}
                        autoFocus
                        required
                        data-testid={`${testId}-feedback`}
                    />
                    {children}
                    {error && (
                        <p className="mt-3 text-xs text-danger" role="alert">
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={sending}
                            onClick={close}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            loading={sending}
                            disabled={!text}
                            data-testid={`${testId}-confirm`}
                        >
                            {action}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
