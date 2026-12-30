'use client';

import { useRouter } from '@/i18n/navigation';
import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';
import { CalendarClock, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import type { Task } from '@/lib/api/tasks';
import { scheduleTaskAction, unscheduleTaskAction } from '@/app/actions/tasks';
import { TaskRecurringSection } from './TaskRecurringSection';
import { AccountRequiredNote } from '@/components/anonymous/AccountRequiredNote';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { dateTimeInputOf, instantOfInput } from '@/lib/zoned-input';

/**
 * Tasks upgrades — the Task-detail Schedule section.
 *
 * One control for the three schedule modes a Task can be in:
 *
 *   - **Run once** — no schedule at all; the Task runs when a human (or
 *     an agent) dispatches it. This is the default and the state a Task
 *     returns to when a schedule is removed.
 *   - **Scheduled** — one-shot: `tasks.scheduledAt` holds a future
 *     instant, the cron dispatcher CAS-claims it and dispatches THIS
 *     Task (no clone).
 *   - **Recurring** — the pre-existing RRULE/cron template mode, still
 *     owned by {@link TaskRecurringSection}: the dispatcher spawns a
 *     fresh instance per occurrence.
 *
 * The modes are mutually exclusive server-side (`scheduleTask` refuses a
 * recurring template), so the radio mirrors that rather than pretending
 * both can be armed at once.
 */

type ScheduleMode = 'once' | 'scheduled' | 'recurring';

export function TaskScheduleSection({
    task,
    canEdit = false,
}: {
    task: Task;
    /** Only the owner of the Task may pause and resume its repetition. */
    canEdit?: boolean;
}) {
    const t = useTranslations('dashboard.tasksPage.schedule');
    const initialMode: ScheduleMode = task.isRecurring
        ? 'recurring'
        : task.scheduledAt
          ? 'scheduled'
          : 'once';
    const [mode, setMode] = useState<ScheduleMode>(initialMode);

    const MODE_LABEL: Record<ScheduleMode, string> = {
        once: t('modeOnce'),
        scheduled: t('modeScheduled'),
        recurring: t('modeRecurring'),
    };

    return (
        <div className="space-y-3" data-testid="task-schedule-section">
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3">
                <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-text-muted" />
                    {t('section')}
                </h2>
                <div
                    role="radiogroup"
                    aria-label={t('section')}
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {(Object.keys(MODE_LABEL) as ScheduleMode[]).map((value) => (
                        <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={mode === value}
                            onClick={() => setMode(value)}
                            data-testid={`task-schedule-mode-${value}`}
                            className={cn(
                                'px-2.5 py-1.5 text-xs font-medium rounded border transition-colors',
                                mode === value
                                    ? 'border-primary bg-primary/10 text-primary'
                                    : 'border-border/60 dark:border-border-dark/60 text-text-secondary hover:text-text dark:text-text-secondary-dark dark:hover:text-text-dark',
                            )}
                        >
                            {MODE_LABEL[value]}
                        </button>
                    ))}
                </div>

                {mode === 'once' && <RunOncePanel task={task} />}
                {mode === 'scheduled' && <ScheduledPanel task={task} />}
                {mode === 'recurring' && (
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('recurringHint')}
                    </p>
                )}
            </section>

            {/* The recurring cadence keeps its own panel — the mode radio
                only decides whether it is on screen. */}
            {mode === 'recurring' && <TaskRecurringSection task={task} canEdit={canEdit} />}
        </div>
    );
}

function RunOncePanel({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.schedule');
    const dateTimeText = useDateTimeText();
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const handleClear = () => {
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    await unscheduleTaskAction(task.id);
                    router.refresh();
                } catch (err) {
                    setError(readableErrorMessage(err, t('unscheduleError')));
                }
            })();
        });
    };

    return (
        <div className="space-y-2">
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('onceHint')}</p>
            {/* A Task still carrying a one-shot slot is not "run once"
                yet — offer the removal that actually makes it so. */}
            {task.scheduledAt && !task.isRecurring && (
                <div className="space-y-1">
                    <p className="text-[11px] text-warning">
                        {t('stillScheduled', {
                            at: dateTimeText(task.scheduledAt),
                        })}
                    </p>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger gap-1.5"
                        onClick={handleClear}
                        disabled={pending}
                        data-testid="task-schedule-clear"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        {pending ? '…' : t('unschedule')}
                    </Button>
                </div>
            )}
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}

function ScheduledPanel({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.schedule');
    const dateTimeText = useDateTimeText();
    const router = useRouter();
    const timeZone = usePageTimeZone();
    // What was typed; until then the field follows the Task and the zone of the page.
    const [typedRunAt, setRunAt] = useState<string | null>(null);
    const runAt = typedRunAt ?? dateTimeInputOf(task.scheduledAt, timeZone);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    if (task.isRecurring) {
        return (
            <p className="text-xs text-warning" data-testid="task-schedule-recurring-conflict">
                {t('recurringConflict')}
            </p>
        );
    }

    const handleSave = () => {
        const parsed = instantOfInput(runAt, timeZone);
        if (!parsed) {
            setError(t('errorInvalidDate'));
            return;
        }
        if (parsed.getTime() <= Date.now()) {
            setError(t('errorPastDate'));
            return;
        }
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    await scheduleTaskAction(task.id, parsed.toISOString());
                    router.refresh();
                } catch (err) {
                    setError(readableErrorMessage(err, t('scheduleError')));
                }
            })();
        });
    };

    const handleClear = () => {
        setError(null);
        startTransition(() => {
            void (async () => {
                try {
                    await unscheduleTaskAction(task.id);
                    setRunAt('');
                    router.refresh();
                } catch (err) {
                    setError(readableErrorMessage(err, t('unscheduleError')));
                }
            })();
        });
    };

    return (
        <div className="space-y-2">
            <AccountRequiredNote action="schedule" />
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {t('scheduledHint')}
            </p>
            <label className="block text-[10px] text-text-muted" htmlFor="task-schedule-run-at">
                {t('runAt')}
            </label>
            <input
                id="task-schedule-run-at"
                type="datetime-local"
                value={runAt}
                onChange={(e) => setRunAt(e.target.value)}
                disabled={pending}
                data-testid="task-schedule-run-at"
                className="w-full rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark px-2 h-8 text-xs"
            />
            {task.scheduledAt && (
                <p className="text-[11px] text-text-secondary dark:text-text-secondary-dark">
                    {task.scheduleClaimedAt
                        ? t('firedAt', { at: dateTimeText(task.scheduleClaimedAt) })
                        : t('armedFor', { at: dateTimeText(task.scheduledAt) })}
                </p>
            )}
            <div className="flex items-center gap-2">
                <Button
                    size="sm"
                    onClick={handleSave}
                    disabled={pending || !runAt}
                    data-testid="task-schedule-save"
                >
                    {pending ? '…' : t('save')}
                </Button>
                {task.scheduledAt && (
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        onClick={handleClear}
                        disabled={pending}
                        data-testid="task-schedule-clear"
                    >
                        {t('unschedule')}
                    </Button>
                )}
            </div>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}
