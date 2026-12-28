import 'server-only';
import { ApiResponseError, serverFetch, serverMutation } from './server-api';
import type { Task } from './tasks';
import type {
    InstantiateTemplateInput,
    SaveTaskTemplateInput,
    TaskTemplateRow,
} from './task-templates.shared';

export type { InstantiateTemplateInput, TaskTemplateRow } from './task-templates.shared';

/** What the API answers for an id that is not one, that is gone, or that belongs to somebody else. */
const NO_SUCH_TEMPLATE_STATUSES = [400, 404];

function isNoSuchTemplate(error: unknown): boolean {
    if (!(error instanceof ApiResponseError)) return false;
    return NO_SUCH_TEMPLATE_STATUSES.includes(error.statusCode);
}

/**
 * Tasks upgrades — workflow Task Templates API client
 * (`/api/task-templates`). Listing seeds the default
 * "Compound Engineering Workflow" server-side on a user's first call.
 */
export const taskTemplatesAPI = {
    async list() {
        return serverFetch<{ data: TaskTemplateRow[] }>('/task-templates', { method: 'GET' });
    },

    async get(id: string): Promise<TaskTemplateRow | null> {
        try {
            return await serverFetch<TaskTemplateRow>(`/task-templates/${encodeURIComponent(id)}`, {
                method: 'GET',
            });
        } catch (error) {
            if (isNoSuchTemplate(error)) return null;
            throw error;
        }
    },

    async create(input: SaveTaskTemplateInput & { slug: string }) {
        return serverMutation<TaskTemplateRow>({
            endpoint: '/task-templates',
            data: { ...input },
            method: 'POST',
            wrapInData: false,
        });
    },

    async update(id: string, input: SaveTaskTemplateInput) {
        return serverMutation<TaskTemplateRow>({
            endpoint: `/task-templates/${encodeURIComponent(id)}`,
            data: { ...input },
            method: 'PATCH',
            wrapInData: false,
        });
    },

    async instantiate(id: string, input: InstantiateTemplateInput) {
        return serverMutation<{ parentTask: Task; subtasks: Task[] }>({
            endpoint: `/task-templates/${id}/instantiate`,
            data: input as unknown as Record<string, unknown>,
            method: 'POST',
            wrapInData: false,
        });
    },

    async remove(id: string) {
        return serverMutation<{ deleted: true }>({
            endpoint: `/task-templates/${id}`,
            data: {},
            method: 'DELETE',
            wrapInData: false,
        });
    },
};
