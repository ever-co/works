'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import type { ScheduleHealth } from '@/lib/api/schedules';

/**
 * OK / FAILING / NEVER RUNS for one Schedule. Health only tells that a Schedule can fire, so one whose
 * fires keep failing is told apart here: a green OK above its last error would be a contradiction.
 *
 * Health is never conveyed by colour alone: the badge always carries the
 * word, and a NEVER RUNS badge puts the reason in its accessible name (and
 * its tooltip), so a screen reader hears why, not just that.
 */
export function ScheduleHealthBadge({
    health,
    isFailing = false,
    className,
}: {
    health?: ScheduleHealth | null;
    isFailing?: boolean;
    className?: string;
}) {
    const t = useTranslations('dashboard.schedules.health');
    if (!health) return null;

    if (health.ok && isFailing) {
        return (
            <span
                data-testid="schedule-health-badge"
                data-health="failing"
                aria-label={t('badgeLabel', { status: t('failing') })}
                className={cn(
                    'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
                    'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
                    className,
                )}
            >
                {t('failing')}
            </span>
        );
    }

    if (health.ok) {
        return (
            <span
                data-testid="schedule-health-badge"
                data-health="ok"
                aria-label={t('badgeLabel', { status: t('ok') })}
                className={cn(
                    'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
                    'bg-success/10 text-success dark:bg-success/15',
                    className,
                )}
            >
                {t('ok')}
            </span>
        );
    }

    const reason = health.reasonKey ? t(`reasons.${health.reasonKey}`) : null;
    const label = t('badgeLabel', { status: t('neverRuns') });
    return (
        <span
            data-testid="schedule-health-badge"
            data-health="never-runs"
            data-reason={health.reason ?? undefined}
            title={reason ?? undefined}
            aria-label={reason ? `${label}. ${reason}` : label}
            className={cn(
                'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide',
                'bg-danger/10 text-danger dark:bg-danger/15',
                className,
            )}
        >
            {t('neverRuns')}
        </span>
    );
}
