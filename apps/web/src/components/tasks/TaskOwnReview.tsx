'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { answerTaskReviewAction, type TaskPeopleResult } from '@/app/actions/task-people';
import { Button } from '@/components/ui/button';
import type { TaskReviewAnswer, TaskReviewingPerson } from '@/lib/api/task-people.shared';
import { taskRefusalText } from '@/lib/tasks/task-refusal-text.shared';
import { FeedbackDialog } from './FeedbackDialog';

/** What a person asked to review reads above the buttons, by the answer they gave. */
const OWN_REVIEW_KEYS = {
    pending: 'review.waiting',
    approved: 'review.approved',
    'requested-changes': 'review.changesRequested',
} as const satisfies Record<TaskReviewingPerson['state'], string>;

/** Where a person asked to review a Task answers, for as long as it is in review. */
export function TaskOwnReview({
    taskId,
    state,
    locked,
    onAnswered,
}: {
    taskId: string;
    state: TaskReviewingPerson['state'];
    locked: boolean;
    onAnswered: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    const tRefusal = useTranslations('dashboard.tasksPage.refusal');
    const [sending, setSending] = useState<TaskReviewAnswer['state'] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [asking, setAsking] = useState(false);
    const [feedback, setFeedback] = useState('');

    const isSending = sending !== null;
    const isLocked = locked || isSending;

    const send = async (answer: TaskReviewAnswer) => {
        if (isLocked) return;
        setSending(answer.state);
        setError(null);
        const result = await answerTaskReviewAction(taskId, answer).catch((): TaskPeopleResult => ({
            ok: false,
        }));
        setSending(null);
        if (!result.ok) {
            setError(taskRefusalText({ code: result.code }, tRefusal, t('failed')));
            return;
        }
        setAsking(false);
        setFeedback('');
        onAnswered();
    };

    const requestChanges = () => {
        const text = feedback.trim();
        if (text) void send({ state: 'requested-changes', feedback: text });
    };

    const openDialog = () => {
        setError(null);
        setAsking(true);
    };

    const closeDialog = () => {
        setError(null);
        setAsking(false);
    };

    return (
        <div
            className="mb-4 rounded-lg border border-border/60 dark:border-border-dark/60 p-3"
            data-testid="task-own-review"
        >
            <p className="text-xs text-text dark:text-text-dark">{t(OWN_REVIEW_KEYS[state])}</p>
            <p className="mb-2 mt-0.5 text-[11px] text-text-muted">{t('review.advice')}</p>
            <div className="flex flex-wrap gap-2">
                {state !== 'approved' && (
                    <Button
                        type="button"
                        size="sm"
                        disabled={isLocked}
                        loading={sending === 'approved'}
                        onClick={() => void send({ state: 'approved' })}
                    >
                        {t('review.looksGood')}
                    </Button>
                )}
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isLocked}
                    onClick={openDialog}
                >
                    {t('review.askForChanges')}
                </Button>
            </div>
            {error && !asking && (
                <p className="mt-2 text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
            {asking && (
                <FeedbackDialog
                    title={t('review.askForChanges')}
                    hint={t('review.hint')}
                    action={t('review.send')}
                    testId="task-review"
                    feedback={feedback}
                    sending={isSending}
                    error={error}
                    onFeedbackChange={setFeedback}
                    onClose={closeDialog}
                    onSend={requestChanges}
                />
            )}
        </div>
    );
}
