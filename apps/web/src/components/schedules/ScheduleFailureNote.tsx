'use client';

import { useTransition } from 'react';
import { Play, TriangleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { ScheduleEntry } from '@/lib/api/schedules';
import { useResumeSchedule } from './use-resume-schedule';

/** One failure can be bad luck; from two in a row the row says so. */
const FAILURES_WORTH_SHOWING = 2;

/**
 * Under the row of a recurring Task that keeps failing: how often it failed in a row, the last
 * error, and, once the platform paused it, one click to resume.
 */
export function ScheduleFailureNote({
    schedule,
    onChanged,
}: {
    schedule: ScheduleEntry;
    onChanged?: (updated?: ScheduleEntry) => void;
}) {
    const t = useTranslations('dashboard.schedules');
    const [pending, startTransition] = useTransition();
    const resume = useResumeSchedule(schedule.id, onChanged);
    const { failures } = schedule;

    if (!failures) return null;
    const autoPaused = Boolean(failures.autoPausedAt);
    if (!autoPaused && failures.streak < FAILURES_WORTH_SHOWING) return null;

    const headline = autoPaused
        ? t('failures.pausedAfter', { count: failures.pausesAfter })
        : t('failures.inARow', { count: failures.streak });
    const willPause = !autoPaused && schedule.status === 'active';
    const canResume = autoPaused && Boolean(schedule.controls?.resume);

    return (
        <div
            role="cell"
            data-testid="schedule-failure-note"
            className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200 @3xl/main:col-span-full"
        >
            <div className="flex min-w-0 flex-1 items-start gap-2">
                <TriangleAlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                    <p className="font-medium">{headline}</p>
                    {failures.lastError && (
                        <p
                            className="mt-0.5 line-clamp-3 break-words"
                            title={failures.lastError}
                            data-testid="schedule-last-error"
                        >
                            {t('failures.lastError')} <bdi>{failures.lastError}</bdi>
                        </p>
                    )}
                    {willPause && (
                        <p className="mt-0.5">
                            {t('failures.willPause', { count: failures.pausesAfter })}
                        </p>
                    )}
                </div>
            </div>
            {canResume && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() => startTransition(resume)}
                    data-testid="schedule-failure-resume"
                >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('actions.resume')}
                </Button>
            )}
        </div>
    );
}
