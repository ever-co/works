'use client';

import { useTransition } from 'react';
import { PauseCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { undoSchedulePause } from '@/app/actions/dashboard/schedules';
import { ACCOUNT_REQUIRED_CODE } from '@/lib/anonymous/account-required';
import type { ScheduleBulkPause } from '@/lib/api/schedules';
import { undoText } from './pause-everything.shared';
import { answerOrNone, NO_ANSWER_CODE } from './schedule-answer';
import { useCalendarTimeText } from './use-calendar-time-text';
import type { PausedTogether } from './use-paused-together';

const LINK_BUTTON = 'rounded-md px-2 py-1 text-xs font-medium hover:underline disabled:opacity-60';

/** What was paused together, with Undo while the server still takes it. */
export function PausedTogetherNotice({
    paused,
    onUndone,
    onUndoOver,
    onShowPaused,
    onClose,
}: {
    paused: PausedTogether;
    onUndone: () => void;
    onUndoOver: () => void;
    onShowPaused: () => void;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.schedules.pauseAll');
    const tRequired = useTranslations('anonymousAccount.required');
    const tSchedules = useTranslations('dashboard.schedules');
    const { time } = useCalendarTimeText();
    const [pending, startTransition] = useTransition();
    const { batch, isOver } = paused;

    const refused = (code: string) => {
        if (code === NO_ANSWER_CODE) toast.error(tSchedules('noAnswer'));
        else if (code === ACCOUNT_REQUIRED_CODE) toast.error(tRequired('schedule'));
        else if (code === 'UNDO_WINDOW_CLOSED') onUndoOver();
        else if (code === 'SCHEDULE_SOURCES_UNAVAILABLE') toast.error(t('undoLater'));
        else if (code === 'RATE_LIMITED') toast.error(t('rateLimited'));
        else if (code === 'ALREADY_UNDONE') {
            toast.info(t('alreadyUndone'));
            onUndone();
        } else toast.error(t('undoFailed'));
    };

    const undo = () =>
        startTransition(async () => {
            const response = await answerOrNone(undoSchedulePause(batch.bulkActionId));
            if (!response.ok) {
                refused(response.code);
                return;
            }
            const text = undoText(response.undone, t);
            if (response.undone.restored > 0) toast.success(text);
            else toast.error(text);
            onUndone();
        });

    return (
        <section
            role="status"
            data-testid="schedules-paused-together"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3"
        >
            <PauseCircle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <p className="min-w-48 flex-1 break-words text-sm text-text dark:text-text-dark">
                <span className="font-medium">
                    {pausedSentence(t, batch, time(batch.pausedAt))}
                </span>{' '}
                {isOver && t('undoOver')}
                {!isOver && t('undoUntil', { time: time(batch.undoUntil) })}
            </p>
            {!isOver && (
                <button
                    type="button"
                    data-testid="schedules-paused-together-undo"
                    disabled={pending}
                    onClick={undo}
                    className={`${LINK_BUTTON} text-primary`}
                >
                    {pending && t('undoing')}
                    {!pending && t('undo')}
                </button>
            )}
            <button
                type="button"
                data-testid="schedules-paused-together-show"
                onClick={onShowPaused}
                className={`${LINK_BUTTON} text-primary`}
            >
                {t('showPaused')}
            </button>
            {isOver && (
                <button
                    type="button"
                    onClick={onClose}
                    className={`${LINK_BUTTON} text-text-secondary dark:text-text-secondary-dark`}
                >
                    {t('close')}
                </button>
            )}
        </section>
    );
}

function pausedSentence(
    t: ReturnType<typeof useTranslations<'dashboard.schedules.pauseAll'>>,
    batch: ScheduleBulkPause,
    time: string,
): string {
    const count = batch.pausedCount;
    if (batch.agentName) return t('pausedOfAgent', { count, agent: batch.agentName, time });
    return t('paused', { count, time });
}
