import 'server-only';
import { Suspense } from 'react';
import { taskPeopleAPI } from '@/lib/api/task-people';
import type { Task } from '@/lib/api/tasks';
import { getAuthFromCookie } from '@/lib/auth';
import { TaskPeopleLoading, TaskPeoplePanel } from './TaskPeoplePanel';

/** Who has a part in the Task, read on the server without holding back the rest of the page. */
export function TaskPeopleSlot({ task }: { task: Task }) {
    return (
        <Suspense fallback={<TaskPeopleLoading />}>
            <LoadedTaskPeople task={task} />
        </Suspense>
    );
}

async function LoadedTaskPeople({ task }: { task: Task }) {
    const [people, me] = await Promise.all([
        taskPeopleAPI.list(task.id).catch(() => null),
        getAuthFromCookie(),
    ]);
    return (
        <TaskPeoplePanel
            taskId={task.id}
            organizationId={task.organizationId ?? null}
            inReview={task.status === 'in_review'}
            meId={me?.id ?? null}
            canChange={me?.id === task.userId}
            approvalRequired={task.requireAllApprovers}
            people={people}
        />
    );
}
