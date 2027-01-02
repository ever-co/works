'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { taskIdOf, taskNameOf, type TaskActivityRowInput } from './task-activity-text';
import { useTaskActivityHref } from './use-task-activity-href';
import { useTaskActivityText } from './use-task-activity-text';

function stopRowToggle(event: MouseEvent) {
    event.stopPropagation();
}

/**
 * The summary of an Activity row. A Task row of a known kind names its Task and what happened
 * ("Fix the login page: Moved from To do to In progress"); every other row shows `fallback`.
 *
 * A row stores the Task's title only when it was created or renamed, so the other rows say
 * "A Task". With `linkTask`, the name opens the Task, unless the row records its deletion or no
 * Task page would open from here (see `taskActivityHref`).
 */
export function ActivitySummaryText({
    activity,
    fallback,
    linkTask = false,
}: {
    activity: TaskActivityRowInput & { organizationId?: string | null };
    fallback: ReactNode;
    linkTask?: boolean;
}) {
    const t = useTranslations('dashboard.tasksPage.activity.rows');
    const rowText = useTaskActivityText();
    const taskHref = useTaskActivityHref();
    const what = rowText(activity);
    const taskId = taskIdOf(activity);

    if (what === null || taskId === null) {
        return <>{fallback}</>;
    }

    const name = taskNameOf(activity) ?? t('unnamedTask');
    const taskStillExists = activity.actionType !== 'task_deleted';
    const href = taskHref(taskId, activity.organizationId);

    const taskName = (chunks: ReactNode) => {
        const opensTask = linkTask && taskStillExists && href !== null;
        if (!opensTask) {
            return <span className="font-medium">{chunks}</span>;
        }
        return (
            <Link
                href={href}
                className="text-primary hover:underline font-medium"
                onClick={stopRowToggle}
            >
                {chunks}
            </Link>
        );
    };

    return <>{t.rich('line', { name, what, task: taskName })}</>;
}
