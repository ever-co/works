'use client';

import { useTranslations } from 'next-intl';
import { CornerLeftUp, EyeOff, ListTree, Repeat } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type { Task } from '@/lib/api/tasks';
import { TASK_SUBTASKS_ANCHOR } from '@/lib/tasks/task-board-family';
import { cn } from '@/lib/utils/cn';

const CHIP =
    'inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-[10px] bg-surface-secondary text-text-secondary dark:bg-surface-secondary-dark dark:text-text-secondary-dark';

/** "3 of 6 done": the direct sub-tasks of a card, opening their list in the Task. */
export function TaskSubtasksChip({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.boardSubtasks');
    const subtasks = task.subtasks;
    if (!subtasks) return null;

    const isComplete = subtasks.done === subtasks.total;
    return (
        <Link
            href={`${ROUTES.DASHBOARD_TASK(task.id)}#${TASK_SUBTASKS_ANCHOR}`}
            data-testid="task-subtasks-chip"
            title={t('doneTitle')}
            className={cn(CHIP, 'hover:underline', isComplete && 'text-success dark:text-success')}
        >
            <ListTree className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
                {t('done', { done: subtasks.done, total: subtasks.total })}
            </span>
        </Link>
    );
}

/** "Sub-task of Launch page", opening the parent. */
export function TaskParentChip({ task }: { task: Task }) {
    const t = useTranslations('dashboard.tasksPage.boardSubtasks');
    const parent = task.parent;
    if (!parent) return null;

    const label = t('of', { parent: parent.title });
    return (
        <Link
            href={ROUTES.DASHBOARD_TASK(parent.id)}
            data-testid="task-parent-chip"
            title={label}
            className={cn(CHIP, 'hover:underline')}
        >
            <CornerLeftUp className="h-3 w-3 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
            <span className="truncate">{label}</span>
        </Link>
    );
}

/** Marks a recurring Task: a schedule that makes Tasks, not a piece of work somebody moves. */
export function TaskRecurringChip() {
    const t = useTranslations('dashboard.tasksPage.recurringStrip');

    return (
        <span data-testid="task-recurring-chip" title={t('chipTitle')} className={CHIP}>
            <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('chip')}</span>
        </span>
    );
}

/** Marks a Task that a trigger keeps off the board, wherever it is shown all the same. */
export function TaskHiddenChip({ task }: { task: Pick<Task, 'hiddenFromBoard'> }) {
    const t = useTranslations('dashboard.tasksPage.boardHidden');
    if (!task.hiddenFromBoard) return null;

    return (
        <span data-testid="task-hidden-chip" title={t('chipTitle')} className={CHIP}>
            <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('chip')}</span>
        </span>
    );
}
