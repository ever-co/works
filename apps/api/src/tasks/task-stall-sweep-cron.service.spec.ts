jest.mock('@ever-works/agent/cache', () => ({}));
jest.mock('@ever-works/agent/tasks-domain', () => ({}));
jest.mock('@ever-works/agent/config', () => ({
    config: { trigger: { shouldUseTrigger: jest.fn() } },
}));

import { config } from '@ever-works/agent/config';
import { TaskStallSweepCronService } from './task-stall-sweep-cron.service';

describe('TaskStallSweepCronService', () => {
    const shouldUseTrigger = config.trigger.shouldUseTrigger as jest.Mock;

    function make() {
        const summary = { limit: 500, stalledCount: 0, notified: 0, failed: 0 };
        const dispatcher = { notifyStalled: jest.fn().mockResolvedValue(summary) };
        const lock = {
            runExclusive: jest.fn((_key: string, pass: () => Promise<unknown>) => pass()),
        };
        const service = new TaskStallSweepCronService(dispatcher as never, lock as never);
        return { service, dispatcher, lock };
    }

    it('leaves the pass to the scheduled task when Trigger.dev is the runtime', async () => {
        shouldUseTrigger.mockReturnValue(true);
        const { service, dispatcher, lock } = make();
        await service.runSweep();
        expect(lock.runExclusive).not.toHaveBeenCalled();
        expect(dispatcher.notifyStalled).not.toHaveBeenCalled();
    });

    it('runs one locked pass on any other install, and a failed pass never throws', async () => {
        shouldUseTrigger.mockReturnValue(false);
        const { service, dispatcher, lock } = make();
        await service.runSweep();
        expect(lock.runExclusive).toHaveBeenCalledWith(
            'tasks:stall-sweep',
            expect.any(Function),
            expect.objectContaining({ ttlMs: 30 * 60 * 1000 }),
        );
        expect(dispatcher.notifyStalled).toHaveBeenCalledTimes(1);

        dispatcher.notifyStalled.mockRejectedValueOnce(new Error('down'));
        await expect(service.runSweep()).resolves.toBeUndefined();
    });
});
