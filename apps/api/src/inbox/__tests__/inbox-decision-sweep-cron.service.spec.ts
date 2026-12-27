import { MODULE_METADATA } from '@nestjs/common/constants';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import {
    INBOX_DECISION_SWEEP_LOCK_KEY,
    InboxDecisionSweepCronService,
} from '../inbox-decision-sweep-cron.service';
import { InboxApiModule } from '../inbox.module';

type RunExclusive = (key: string, run: () => Promise<void>) => Promise<void>;

function makeCron(runExclusive: RunExclusive) {
    const archiveSourceGoneDecisions = jest.fn(async () => 3);
    const lock = { runExclusive: jest.fn(runExclusive) };
    const cron = new InboxDecisionSweepCronService(
        { archiveSourceGoneDecisions } as never,
        lock as never,
    );
    return { cron, lock, archiveSourceGoneDecisions };
}

describe('InboxDecisionSweepCronService', () => {
    it('runs one pass every 30 minutes, under its own lock', async () => {
        const { cron, lock, archiveSourceGoneDecisions } = makeCron((_key, run) => run());

        await cron.sweep();

        expect(lock.runExclusive.mock.calls[0][0]).toBe(INBOX_DECISION_SWEEP_LOCK_KEY);
        expect(archiveSourceGoneDecisions).toHaveBeenCalledTimes(1);
        const schedule = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', cron.sweep);
        expect(schedule.cronTime).toBe('0 */30 * * * *');
    });

    it('does nothing while another instance holds the lock', async () => {
        const { cron, archiveSourceGoneDecisions } = makeCron(async () => undefined);

        await cron.sweep();

        expect(archiveSourceGoneDecisions).not.toHaveBeenCalled();
    });

    it('never throws out of the schedule', async () => {
        const { cron, archiveSourceGoneDecisions } = makeCron((_key, run) => run());
        archiveSourceGoneDecisions.mockRejectedValueOnce(new Error('db down'));

        await expect(cron.sweep()).resolves.toBeUndefined();
    });

    it('is provided by the Inbox module together with its lock', () => {
        const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, InboxApiModule);

        expect(providers).toContain(InboxDecisionSweepCronService);
        expect(providers).toContain(DistributedTaskLockService);
    });
});
