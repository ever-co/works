import { AlertCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { WorkScheduleStatus } from '@/lib/api/enums';
import type { WorkScheduleDto } from '@/lib/api/types-only';

/** Says why a schedule stopped without a person, and what to do before it starts again. */
export function WhyStopped({ schedule }: { schedule: WorkScheduleDto }) {
    const t = useTranslations('dashboard.workDetail.schedule.card.stopped');
    const reason = schedule.pausedReason;
    const isPaused = schedule.status === WorkScheduleStatus.PAUSED;
    if (!isPaused || !reason || reason === 'person') return null;

    return (
        <div
            role="status"
            data-testid="schedule-why-stopped"
            className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-text dark:text-text-dark"
        >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="min-w-0">{t(reason, { count: schedule.failureCount })}</p>
        </div>
    );
}
