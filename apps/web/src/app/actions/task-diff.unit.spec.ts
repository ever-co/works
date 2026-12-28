import { expect, it, vi } from 'vitest';

const { readDiff, ApiResponseError } = vi.hoisted(() => ({
    readDiff: vi.fn(),
    ApiResponseError: class extends Error {
        constructor(
            message: string,
            public readonly statusCode: number,
            public readonly code?: string,
        ) {
            super(message);
        }
    },
}));

vi.mock('@/lib/api/tasks', () => ({ tasksAPI: { diff: readDiff } }));
vi.mock('@/lib/api/server-api', () => ({ ApiResponseError }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'ana' }) }));

import { getTaskDiffAction, type TaskDiffActionResult } from './tasks';

it('tells a reader who is not in the Work apart from a Task without a pull request', async () => {
    const outside: TaskDiffActionResult = { ok: false, code: 'NEEDS_WORK' };
    readDiff.mockRejectedValueOnce(new ApiResponseError('Refused', 403, 'TASK_PART_NEEDS_WORK'));
    await expect(getTaskDiffAction('task-1')).resolves.toEqual(outside);

    const closed = new ApiResponseError('Refused', 403, 'TASK_REPOSITORY_CLOSED');
    readDiff.mockRejectedValueOnce(closed);
    const noAccount = { ok: false, code: 'REPOSITORY_CLOSED' };
    await expect(getTaskDiffAction('task-1')).resolves.toEqual(noAccount);

    readDiff.mockRejectedValueOnce(new ApiResponseError('No branch', 404));
    await expect(getTaskDiffAction('task-1')).resolves.toEqual({ ok: false, code: 'NOT_FOUND' });
});
