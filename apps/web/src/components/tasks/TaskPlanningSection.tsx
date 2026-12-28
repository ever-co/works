'use client';

import { useRouter } from '@/i18n/navigation';
import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { usePageTimeZone } from '@/components/time-zone/PageTimeZone';
import { CalendarRange } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import type { Task } from '@/lib/api/tasks';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { isEstimateMinutes, MAX_ESTIMATE_MINUTES } from '@/lib/tasks/estimate-minutes';
import { cn } from '@/lib/utils/cn';
import { dateInputOf, instantOfInput } from '@/lib/zoned-input';
import { updateTaskPlanningAction } from '@/app/actions/tasks';

/**
 * EW-P2-3 — the Task-detail Planning section: due date, start date and the
 * estimate. Planning only (nothing runs at these times — that is the Schedule
 * section). The due date is the end of the picked day in the zone of the page,
 * the start date its beginning; clearing a field sends `null`.
 */
export function TaskPlanningSection({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.planning');
    const router = useRouter();
    const timeZone = usePageTimeZone();
    const savedDue = dateInputOf(task.dueAt, timeZone);
    const savedStart = dateInputOf(task.startAt, timeZone);
    // What was picked; until then the fields follow the Task and the zone of the page.
    const [pickedDue, setDue] = useState<string | null>(null);
    const [pickedStart, setStart] = useState<string | null>(null);
    const due = pickedDue ?? savedDue;
    const start = pickedStart ?? savedStart;
    const [estimate, setEstimate] = useState<FieldNumber>(task.estimateMinutes ?? null);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const handleSave = () => {
        const dueAt = instantOfInput(`${due}T23:59:59`, timeZone);
        const startAt = instantOfInput(`${start}T00:00:00`, timeZone);
        const isDueUnreadable = due !== '' && dueAt === null;
        const isStartUnreadable = start !== '' && startAt === null;
        if (isDueUnreadable || isStartUnreadable) {
            setError(t('saveError'));
            return;
        }
        if (dueAt && startAt && startAt.getTime() > dueAt.getTime()) {
            setError(t('errorStartAfterDue'));
            return;
        }
        if (!isEstimateMinutes(estimate)) {
            setError(t('errorEstimate'));
            return;
        }
        // Send only what the user changed: a date another system set with a
        // time of day (e.g. a Gauzy due date at 10:00) must not be rewritten to
        // the end of the local day — and re-arm its due-soon notice — just
        // because the estimate was edited.
        const patch: {
            dueAt?: string | null;
            startAt?: string | null;
            estimateMinutes?: number | null;
        } = {};
        if (due !== savedDue) patch.dueAt = dueAt ? dueAt.toISOString() : null;
        if (start !== savedStart) {
            patch.startAt = startAt ? startAt.toISOString() : null;
        }
        if (estimate !== (task.estimateMinutes ?? null)) patch.estimateMinutes = estimate;
        setError(null);
        if (Object.keys(patch).length === 0) return;
        // An async transition: `pending` covers the request itself, so the
        // inputs and Save stay disabled until it settles (no overlapping saves).
        startTransition(async () => {
            // Review 2026-10-17 U9: the refusal comes back as a value, so its reason shows
            // (a thrown one is replaced by a generic text in production).
            try {
                const result = await updateTaskPlanningAction(task.id, patch);
                if (!result.ok) {
                    setError(result.message || t('saveError'));
                    return;
                }
                toast.success(t('saved'));
                router.refresh();
            } catch {
                setError(t('saveError'));
            }
        });
    };

    const inputClass =
        'w-full rounded-md border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark px-2 h-8 text-xs';

    return (
        <section
            className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5 space-y-3"
            data-testid="task-planning-section"
        >
            <h2 className="text-sm font-medium text-text dark:text-text-dark flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-text-muted" />
                {t('section')}
            </h2>
            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('hint')}</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-3">
                <div>
                    <label
                        className="block text-[10px] text-text-muted"
                        htmlFor="task-planning-due"
                    >
                        {t('dueAt')}
                    </label>
                    <input
                        id="task-planning-due"
                        type="date"
                        value={due}
                        onChange={(e) => setDue(e.target.value)}
                        disabled={pending}
                        data-testid="task-planning-due"
                        className={inputClass}
                    />
                </div>
                <div>
                    <label
                        className="block text-[10px] text-text-muted"
                        htmlFor="task-planning-start"
                    >
                        {t('startAt')}
                    </label>
                    <input
                        id="task-planning-start"
                        type="date"
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                        disabled={pending}
                        data-testid="task-planning-start"
                        className={inputClass}
                    />
                </div>
                <div>
                    <label
                        className="block text-[10px] text-text-muted"
                        htmlFor="task-planning-estimate"
                    >
                        {t('estimateMinutes')}
                    </label>
                    <NumberInput
                        id="task-planning-estimate"
                        min={0}
                        max={MAX_ESTIMATE_MINUTES}
                        isWhole
                        value={estimate}
                        onChange={setEstimate}
                        disabled={pending}
                        data-testid="task-planning-estimate"
                        className={cn(inputClass, 'pe-8 rtl:pr-2')}
                    />
                </div>
            </div>
            <Button
                size="sm"
                onClick={handleSave}
                disabled={pending}
                data-testid="task-planning-save"
            >
                {pending ? '…' : t('save')}
            </Button>
            {error && (
                <p className="text-xs text-danger" role="alert">
                    {error}
                </p>
            )}
        </section>
    );
}
