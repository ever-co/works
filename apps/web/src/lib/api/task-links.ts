import 'server-only';
import { serverFetch, serverMutation } from './server-api';
import type { NewTaskLinkKind, TaskLink, TaskLinks } from './task-links.shared';

function addBlock(taskId: string, blockedByTaskId: string) {
    return serverMutation({
        endpoint: `/tasks/${taskId}/blocks`,
        data: { blockedByTaskId },
        method: 'POST',
        wrapInData: false,
    });
}

function addRelation(
    taskId: string,
    relatedTaskId: string,
    kind: 'related' | 'duplicates' | 'follow-up',
) {
    return serverMutation({
        endpoint: `/tasks/${taskId}/relations`,
        data: { relatedTaskId, kind },
        method: 'POST',
        wrapInData: false,
    });
}

export const taskLinksAPI = {
    async list(taskId: string) {
        return serverFetch<TaskLinks>(`/tasks/${taskId}/links`, { method: 'GET' });
    },

    async add(taskId: string, kind: NewTaskLinkKind, otherTaskId: string) {
        switch (kind) {
            case 'blocked-by':
                return addBlock(taskId, otherTaskId);
            case 'blocks':
                return addBlock(otherTaskId, taskId);
            case 'follow-up-of':
                return addRelation(taskId, otherTaskId, 'follow-up');
            default:
                return addRelation(taskId, otherTaskId, kind);
        }
    },

    async remove({ id, kind, heldByTaskId }: Pick<TaskLink, 'id' | 'kind' | 'heldByTaskId'>) {
        const isBlock = kind === 'blocked-by' || kind === 'blocks';
        const collection = isBlock ? 'blocks' : 'relations';
        return serverMutation({
            endpoint: `/tasks/${heldByTaskId}/${collection}/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};
