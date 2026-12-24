import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `task-branch-gc`: the API ends every call before the worker stops waiting for it, so the job has
 * to call again until the night's 200 Tasks are looked at or none is left.
 */

const h = vi.hoisted(() => ({
    recorded: [] as Array<{ run: () => Promise<unknown> }>,
    sweepStaleBranches: vi.fn(),
}));

vi.mock('@trigger.dev/sdk', () => ({
    schedules: {
        task: (params: { run: () => Promise<unknown> }) => {
            h.recorded.push(params);
            return params;
        },
    },
    logger: { info: vi.fn() },
}));
vi.mock('@ever-works/agent/tasks-domain', () => ({
    TaskWorkspaceService: class TaskWorkspaceService {},
}));
vi.mock('../../../trigger/worker/modules/trigger-internal.module', () => ({
    TriggerInternalModule: class TriggerInternalModule {},
}));
vi.mock('../../../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: (_name: string, run: (context: unknown) => Promise<unknown>) =>
        run({ get: () => ({ sweepStaleBranches: h.sweepStaleBranches }) }),
}));

import '../task-branch-gc.task';

const STARTED_AT = '2026-12-24T04:41:00.000Z';
const answer = (cleaned: number, looked: number, isFinished: boolean) => ({
    cleaned,
    looked,
    startedAt: STARTED_AT,
    isFinished,
});
const run = () => h.recorded[0].run();
const limits = () => h.sweepStaleBranches.mock.calls.map(([options]) => options.limit);

describe('task-branch-gc task', () => {
    beforeEach(() => h.sweepStaleBranches.mockReset());

    it('calls again for the rest of the same night until the API says it is finished', async () => {
        h.sweepStaleBranches
            .mockResolvedValueOnce(answer(1, 30, false))
            .mockResolvedValueOnce(answer(2, 12, true));

        await expect(run()).resolves.toEqual({ cleaned: 3, looked: 42 });

        expect(limits()).toEqual([200, 170]);
        expect(h.sweepStaleBranches.mock.calls[1][0].startedAt).toBe(STARTED_AT);
    });

    it('stops after 200 Tasks', async () => {
        h.sweepStaleBranches.mockResolvedValue(answer(0, 100, false));

        await expect(run()).resolves.toEqual({ cleaned: 0, looked: 200 });

        expect(limits()).toEqual([200, 100]);
    });

    it('calls once when the API is older and does not say whether it is finished', async () => {
        h.sweepStaleBranches.mockResolvedValue({ cleaned: 4 });

        await expect(run()).resolves.toMatchObject({ cleaned: 4 });

        expect(h.sweepStaleBranches).toHaveBeenCalledTimes(1);
    });
});
