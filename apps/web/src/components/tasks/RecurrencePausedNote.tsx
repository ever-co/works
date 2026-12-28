'use client';

import { TriangleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useDateTimeText } from '@/components/ui/show-datetime';
import type { Task } from '@/lib/api/tasks';

/** Since when a repeating Task is paused and, when the platform paused it, why. Nothing while it runs. */
export function RecurrencePausedNote({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.recurring');
    const tFailures = useTranslations('dashboard.schedules.failures');
    const dateTimeText = useDateTimeText();
    if (!task.recurrencePausedAt) return null;

    // A later run that worked can have cleared the count while the Task stayed paused.
    const failures = task.recurrenceFailureStreak ?? 0;
    const hasFailureReason = Boolean(task.recurrenceAutoPausedAt) && failures > 0;
    if (!hasFailureReason) {
        return (
            <p
                className="text-xs text-text-secondary dark:text-text-secondary-dark"
                data-testid="task-recurring-paused"
            >
                {t('pausedSince', { date: dateTimeText(task.recurrencePausedAt) })}
            </p>
        );
    }

    const headline = t('pausedAfterFailures', {
        count: failures,
        date: dateTimeText(task.recurrencePausedAt),
    });
    return (
        <div
            className="flex min-w-0 items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            data-testid="task-recurring-paused"
        >
            <TriangleAlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
                <p className="font-medium">{headline}</p>
                {task.recurrenceLastError && (
                    <p
                        className="mt-0.5 line-clamp-4 break-words"
                        title={task.recurrenceLastError}
                        data-testid="task-recurring-last-error"
                    >
                        {tFailures('lastError')} <bdi>{task.recurrenceLastError}</bdi>
                    </p>
                )}
            </div>
        </div>
    );
}
