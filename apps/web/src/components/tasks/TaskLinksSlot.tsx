import 'server-only';
import { Suspense } from 'react';
import { taskLinksAPI } from '@/lib/api/task-links';
import { TaskLinksLoading, TaskLinksSection } from './TaskLinksSection';

interface TaskLinksSlotProps {
    taskId: string;
    taskSlug: string;
}

/** The Task's links, read on the server without holding back the rest of the page. */
export function TaskLinksSlot(props: TaskLinksSlotProps) {
    return (
        <Suspense fallback={<TaskLinksLoading />}>
            <LoadedTaskLinks {...props} />
        </Suspense>
    );
}

async function LoadedTaskLinks({ taskId, taskSlug }: TaskLinksSlotProps) {
    const links = await taskLinksAPI.list(taskId).catch(() => null);
    return <TaskLinksSection taskId={taskId} taskSlug={taskSlug} state={links} />;
}
