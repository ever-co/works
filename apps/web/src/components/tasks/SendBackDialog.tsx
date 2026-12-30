'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { sendTaskBackAction, type SendTaskBackResult } from '@/app/actions/tasks';
import { Checkbox } from '@/components/ui/checkbox';
import type { RunBatchItemResult } from '@/lib/api/tasks';
import { FeedbackDialog } from './FeedbackDialog';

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

    const handleFeedbackChange = (value: string) => {
        onFeedbackChange(value);
        setError(null);
    };

    return (
        <FeedbackDialog
            title={t('title')}
            hint={t('hint')}
            action={t('action')}
            testId="task-send-back"
            feedback={feedback}
            sending={sending}
            error={error}
            onFeedbackChange={handleFeedbackChange}
            onClose={onClose}
            onSend={() => void send()}
        >
            <div className="mt-3">
                <Checkbox
                    label={t('runNow')}
                    checked={runNow}
                    disabled={sending}
                    onChange={(event) => setRunNow(event.target.checked)}
                />
            </div>
        </FeedbackDialog>
    );
}
