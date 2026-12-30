import { beforeEach, describe, expect, it, vi } from 'vitest';

const { instantiate, revalidatePath } = vi.hoisted(() => ({
    instantiate: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'u1' }) }));
vi.mock('@/lib/api/task-templates', () => ({ taskTemplatesAPI: { instantiate } }));
vi.mock('@/app/actions/agents', () => ({ listAgentOptionsAction: vi.fn() }));
// The real one is `server-only`; same stand-in as the sibling action specs.
vi.mock('@/lib/api/server-api', () => ({
    ApiResponseError: class ApiResponseError extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
            public readonly details?: Record<string, unknown>,
        ) {
            super(message);
        }
    },
}));

import { ApiResponseError } from '@/lib/api/server-api';
import { instantiateTaskTemplateAction } from './task-templates';

const start = () => instantiateTaskTemplateAction('template-1', { title: 'Feature' });

describe('instantiateTaskTemplateAction', () => {
    beforeEach(() => {
        instantiate.mockReset();
        revalidatePath.mockReset();
    });

    it('returns the Tasks it made and refreshes the list', async () => {
        const made = { parentTask: { id: 'task-1' }, subtasks: [] };
        instantiate.mockResolvedValue(made);

        await expect(start()).resolves.toEqual(made);
        expect(revalidatePath).toHaveBeenCalledWith('/tasks');
    });

    it('says which step has an Agent that can no longer be used', async () => {
        const refused = new ApiResponseError('Refused', 400, 'task_template_step_agent', {
            step: 2,
        });
        instantiate.mockRejectedValue(refused);

        await expect(start()).resolves.toEqual({ refusedStep: 2 });
        expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('passes every other failure on', async () => {
        const failed = new ApiResponseError('Failed', 500);
        instantiate.mockRejectedValue(failed);
        await expect(start()).rejects.toBe(failed);
    });
});
