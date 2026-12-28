'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { sendTaskBackAction, type SendTaskBackResult } from '@/app/actions/tasks';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import type { RunBatchItemResult } from '@/lib/api/tasks';

/** The API's cap for one feedback. */
const MAX_FEEDBACK_LENGTH = 8000;
/** A run is given each feedback cut to this many bytes (`REVIEW_FEEDBACK_ITEM_MAX_BYTES`). */
const MAX_BYTES_A_RUN_READS = 4 * 1024;

function isLongerThanARunReads(text: string): boolean {
    return new TextEncoder().encode(text).length > MAX_BYTES_A_RUN_READS;
}

/** The feedback a Task goes back with. The text belongs to the caller, so closing keeps it. */
export function SendBackDialog({
    taskId,
    feedback,
    onFeedbackChange,
    onClose,
    onSent,
}: {
    taskId: string;
    feedback: string;
    onFeedbackChange: (feedback: string) => void;
    onClose: () => void;
    /** `run` is null when no new run was asked for. */
    onSent: (run: RunBatchItemResult | null) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.sendBack');
    const [runNow, setRunNow] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const isSending = useRef(false);

    const text = feedback.trim();

    const close = () => {
        if (!sending) onClose();
    };

    const send = async () => {
        if (!text || isSending.current) return;
        isSending.current = true;
        setSending(true);
        setError(null);
        const result = await sendTaskBackAction(taskId, { feedback: text, runNow }).catch(
            (): SendTaskBackResult => ({ ok: false, message: '' }),
        );
        isSending.current = false;
        setSending(false);
        if (!result.ok) {
            setError(result.message || t('failed'));
            return;
        }
        onSent(result.run);
    };

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        void send();
    };

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent className="max-w-md">
                <DialogClose onClose={close} />
                <DialogHeader>
                    <DialogTitle className="pe-6 text-base font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <DialogDescription>{t('hint')}</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit}>
                    <Textarea
                        label={t('feedback')}
                        value={feedback}
                        onChange={(event) => {
                            onFeedbackChange(event.target.value);
                            setError(null);
                        }}
                        helperText={isLongerThanARunReads(text) ? t('tooLong') : undefined}
                        maxLength={MAX_FEEDBACK_LENGTH}
                        readOnly={sending}
                        rows={6}
                        autoFocus
                        required
                        data-testid="task-send-back-feedback"
                    />
                    <div className="mt-3">
                        <Checkbox
                            label={t('runNow')}
                            checked={runNow}
                            disabled={sending}
                            onChange={(event) => setRunNow(event.target.checked)}
                        />
                    </div>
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
                            data-testid="task-send-back-confirm"
                        >
                            {t('action')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
