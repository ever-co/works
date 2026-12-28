import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TASK_STALL_SWEEP_CRON as SHARED_CRON } from '@ever-works/contracts';

/** The stall sweep's schedule and its body: resolve the RPC proxy, call `notifyStalled()`. */
const { schedulesTaskMock, loggerInfoMock, withWorkerContextMock, StubDispatcher, StubModule } =
    vi.hoisted(() => {
        class StubDispatcher {}
        class StubModule {}
        return {
            schedulesTaskMock: vi.fn(),
            loggerInfoMock: vi.fn(),
            withWorkerContextMock: vi.fn(),
            StubDispatcher,
            StubModule,
        };
    });

vi.mock('@trigger.dev/sdk', () => ({
    schedules: { task: schedulesTaskMock },
    logger: { info: loggerInfoMock },
}));
vi.mock('@ever-works/agent/tasks-domain', () => ({
    TaskRecurrenceDispatcherService: StubDispatcher,
}));
vi.mock('../trigger/worker/modules/trigger-internal.module', () => ({
    TriggerInternalModule: StubModule,
}));
vi.mock('../trigger/worker/utils/worker-context.utils', () => ({
    withWorkerContext: withWorkerContextMock,
}));

type ScheduleConfig = { id: string; cron: string; run: () => Promise<unknown> };

describe('taskStallSweepTask', () => {
    const notifyStalled = vi.fn();
    let config: ScheduleConfig;

    beforeEach(async () => {
        vi.clearAllMocks();
        vi.resetModules();
        const appContext = {
            get: (token: unknown) => (token === StubDispatcher ? { notifyStalled } : undefined),
        };
        withWorkerContextMock.mockImplementation(
            (_name: string, body: (context: typeof appContext) => Promise<unknown>) =>
                body(appContext),
        );
        await import('../tasks/trigger/task-stall-sweep.task');
        config = schedulesTaskMock.mock.calls[0][0] as ScheduleConfig;
    });

    it('runs every six hours, on the cron the API fallback uses', () => {
        expect(config.id).toBe('task-stall-sweep');
        expect(config.cron).toBe(SHARED_CRON);
    });

    it('sends the notices through the internal module and logs counters only', async () => {
        const summary = { limit: 500, stalledCount: 2, notified: 2, failed: 0 };
        notifyStalled.mockResolvedValue(summary);

        await expect(config.run()).resolves.toEqual(summary);

        expect(withWorkerContextMock).toHaveBeenCalledWith(
            'TaskStallSweep',
            expect.any(Function),
            StubModule,
        );
        expect(loggerInfoMock).toHaveBeenCalledWith('task.stall.sweep.completed', summary);
    });
});
