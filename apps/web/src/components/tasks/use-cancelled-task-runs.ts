'use client';

import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { stopTaskRunsAction, type CancelledTaskRuns } from '@/app/actions/tasks';
import type { WorkingTaskRun } from '@/lib/api/tasks';

/** The names of the Agents behind these runs as one text, each once, and how many there are. */
export function useAgentNamesText() {
    const t = useTranslations('dashboard.tasksPage.cancelRuns');
    const locale = useLocale();
    return (runs: readonly WorkingTaskRun[]) => {
        const names = [...new Set(runs.map((run) => run.agentName || t('someAgent')))];
        const list = new Intl.ListFormat(locale, { type: 'conjunction' });
        return { agents: list.format(names), count: names.length };
    };
}

/** Tells the person what became of the runs of a Task they cancelled. */
export function useCancelledTaskRuns(onRunStopped?: () => void) {
    const t = useTranslations('dashboard.tasksPage.cancelRuns');
    const namesOf = useAgentNamesText();

    const stop = async (runs: WorkingTaskRun[]): Promise<void> => {
        const notStopped = await stopTaskRunsAction(runs).catch(() => runs);
        if (notStopped.length > 0) {
            toast.error(t('stopFailed'), {
                action: { label: t('stopRun'), onClick: () => void stop(notStopped) },
            });
        } else {
            toast.success(t('stopped', { count: runs.length }));
        }
        if (notStopped.length < runs.length) onRunStopped?.();
    };

    const tellStillWorking = (runs: WorkingTaskRun[]): void => {
        toast.info(t('stillWorking', namesOf(runs)), {
            action: { label: t('stopRun'), onClick: () => void stop(runs) },
        });
    };

    /** For a cancel that did not ask about a working run. */
    const tell = (runs: CancelledTaskRuns | undefined): void => {
        if (!runs) return;
        if (runs.stopped > 0) toast.success(t('takenOut', { count: runs.stopped }));
        if (runs.working.length > 0) tellStillWorking(runs.working);
    };

    return { stop, tell, tellStillWorking };
}
