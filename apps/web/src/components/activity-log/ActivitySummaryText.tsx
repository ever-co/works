'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { taskIdOf, taskTitleOf, type TaskActivityRowInput } from './task-activity-text';
import { useTaskActivityText } from './use-task-activity-text';

function stopRowToggle(event: MouseEvent) {
    event.stopPropagation();
}

/**
 * The summary of an Activity row. A Task row of a known kind names its Task and what happened
 * ("Fix the login page: Moved from To do to In progress"); every other row shows `fallback`.
 *
 * A row stores the Task's title only when it was created or renamed, so the other rows say
 * "A Task". With `linkTask`, the name opens the Task, unless the row records its deletion.
 */
export function ActivitySummaryText({
    activity,
    fallback,
    linkTask = false,
}: {
    activity: TaskActivityRowInput;
    fallback: ReactNode;
    linkTask?: boolean;
}) {
    const t = useTranslations('dashboard.tasksPage.activity.rows');
    const rowText = useTaskActivityText();
    const what = rowText(activity);
    const taskId = taskIdOf(activity);

    if (what === null || taskId === null) {
        return <>{fallback}</>;
    }

    const name = taskTitleOf(activity) ?? t('unnamedTask');
    const taskStillExists = activity.actionType !== 'task_deleted';
    const opensTask = linkTask && taskStillExists;

    const taskName = (chunks: ReactNode) => {
        if (!opensTask) {
            return <span className="font-medium">{chunks}</span>;
        }
        return (
            <Link
                href={ROUTES.DASHBOARD_TASK(taskId)}
                className="text-primary hover:underline font-medium"
                onClick={stopRowToggle}
            >
                {chunks}
            </Link>
        );
    };

    return <>{t.rich('line', { name, what, task: taskName })}</>;
}
