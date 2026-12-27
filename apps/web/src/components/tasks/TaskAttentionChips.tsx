'use client';

import { useTranslations } from 'next-intl';
import { CircleHelp, Hourglass } from 'lucide-react';
import {
    isTaskStalled,
    TASK_BOARD_DEFAULT_STALL_AFTER_DAYS,
    taskIdleDays,
} from '@ever-works/contracts';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { Link } from '@/i18n/navigation';
import type { Task } from '@/lib/api/tasks';
import { buildDecisionsHref } from '@/lib/api/inbox.shared';

/** "Waiting for you": opens the open decision of this Task that has waited longest. */
export function TaskWaitingChip({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.board');
    const decisions = task.openDecisions;
    if (!decisions) return null;

    return (
        <Link
            href={buildDecisionsHref({ taskId: task.id }, decisions.firstId)}
            data-testid="task-waiting-chip"
            title={t('waitingForYouTitle')}
            className="inline-flex max-w-full items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:underline dark:bg-amber-900/40 dark:text-amber-300"
        >
            <CircleHelp className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('waitingForYou', { count: decisions.count })}</span>
        </Link>
    );
}

/** The stall rule for one card, the same one that orders the board and sends the notice. */
export function isTaskCardStalled(task: Task, now: Date): boolean {
    return isTaskStalled({
        status: task.status,
        latestRunStatus: task.run?.status ?? task.latestRunStatus,
        updatedAt: task.updatedAt,
        now,
        stallAfterDays: TASK_BOARD_DEFAULT_STALL_AFTER_DAYS,
    });
}

/** "No movement for 3 days", for a card {@link isTaskCardStalled} is true for. */
export function TaskStallFlag({ task, now }: { task: Task; now: Date }) {
    const t = useTranslations('dashboard.tasksPage.board');
    const dateTimeText = useDateTimeText();
    const days = taskIdleDays(task.updatedAt, now);
    const lastChange = dateTimeText(task.updatedAt, SHORT_DATE);

    return (
        <span
            data-testid="task-stall-flag"
            title={t('stalledTitle', { date: lastChange })}
            className="inline-flex max-w-full items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 text-[10px] text-warning"
        >
            <Hourglass className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('stalled', { days })}</span>
        </span>
    );
}
