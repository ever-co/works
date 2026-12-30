import 'server-only';
import { serverFetch, serverMutation } from './server-api';
import type { TaskWatchState } from './task-watch.shared';

export const taskWatchAPI = {
    async state(taskId: string) {
        return serverFetch<TaskWatchState>(`/tasks/${taskId}/watchers`, { method: 'GET' });
    },

    async watch(taskId: string) {
        return serverMutation<TaskWatchState>({
            endpoint: `/tasks/${taskId}/watch`,
            data: {},
            method: 'POST',
            wrapInData: false,
        });
    },

    async unwatch(taskId: string) {
        return serverMutation<TaskWatchState>({
            endpoint: `/tasks/${taskId}/watch`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};
