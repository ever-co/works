import 'server-only';
import { taskWatchAPI } from '@/lib/api/task-watch';
import { TaskWatchButton } from './TaskWatchButton';

/** The Watch button with its first answer read on the server, so its count paints with the page. */
export async function TaskWatchSlot({ taskId, taskSlug }: { taskId: string; taskSlug: string }) {
    const state = await taskWatchAPI.state(taskId).catch(() => null);
    return <TaskWatchButton taskId={taskId} taskSlug={taskSlug} initial={state} />;
}
