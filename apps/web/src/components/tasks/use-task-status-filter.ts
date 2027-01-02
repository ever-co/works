'use client';

import { useMemo, useState, useTransition } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import type { TasksWithStatus } from '@/lib/api/scoped-tasks';
import type { Task, TaskStatus } from '@/lib/api/tasks';
import { TASK_STATUS_PARAM } from '@/lib/shown-rows';
import { parseTaskStatus } from '@/lib/task-counts';

export type TaskStatusChoice = TaskStatus | 'all';

interface TaskStatusFilterInput {
    tasks: Task[];
    total: number;
    withStatus: TasksWithStatus | null;
    /** The tab of a Work, Mission or Idea keeps the status in its address, so that Back finds it. */
    isInAddress: boolean;
}

function onlyWithStatus(tasks: Task[], status: TaskStatusChoice): Task[] {
    if (status === 'all') return tasks;
    return tasks.filter((task) => task.status === status);
}

/**
 * The status pills of a list. The loaded Tasks answer as long as they are all there. Otherwise the
 * server is asked through the address; until it answers, the list keeps the rows it had, or shows
 * the loaded Tasks with that status when it had none.
 */
export function useTaskStatusFilter({
    tasks,
    total,
    withStatus: served,
    isInAddress,
}: TaskStatusFilterInput) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [isAsking, startAsking] = useTransition();
    const [statusFilter, setStatusFilter] = useState<TaskStatusChoice>(() => {
        const inAddress = isInAddress && parseTaskStatus(searchParams?.get(TASK_STATUS_PARAM));
        return inAddress || 'all';
    });
    const [rowsBefore, setRowsBefore] = useState(tasks);

    const hasEveryTask = tasks.length >= total;
    const answer = !hasEveryTask && served?.status === statusFilter ? served : null;
    const needsServer = isInAddress && !hasEveryTask && statusFilter !== 'all';
    const isLoading = needsServer && !answer && isAsking;
    const loadedRows = useMemo(() => onlyWithStatus(tasks, statusFilter), [tasks, statusFilter]);

    let rows = loadedRows;
    if (answer) rows = answer.tasks ?? [];
    const hasRowsBefore = rowsBefore.length > 0;
    if (isLoading && hasRowsBefore) rows = rowsBefore;

    const selectStatus = (next: TaskStatusChoice) => {
        setRowsBefore(rows);
        setStatusFilter(next);
        if (!isInAddress) return;

        const params = new URLSearchParams(searchParams?.toString() ?? '');
        if (next === 'all') params.delete(TASK_STATUS_PARAM);
        else params.set(TASK_STATUS_PARAM, next);
        const query = params.toString();
        const address = query ? `${pathname}?${query}` : pathname;

        const isAnswered = next === 'all' || hasEveryTask || served?.status === next;
        if (isAnswered && !isAsking) {
            // With the state that is there the router would not learn the new address.
            window.history.replaceState(null, '', address);
            return;
        }
        startAsking(() => router.replace(address, { scroll: false }));
    };

    return { statusFilter, selectStatus, rows, answer, isLoading };
}
