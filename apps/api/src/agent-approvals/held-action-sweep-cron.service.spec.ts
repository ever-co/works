import {
    HELD_ACTION_SWEEP_LOCK_KEY,
    HeldActionSweepCronService,
} from './held-action-sweep-cron.service';

type RunExclusive = (key: string, run: () => Promise<void>) => Promise<void>;

function makeCron(runExclusive: RunExclusive) {
    const sweepWaiting = jest.fn(async () => ({ expired: 1, discarded: 0, reminded: 0 }));
    const finishLeftBehind = jest.fn(async () => ({ started: 0, closed: 0 }));
    const lock = { runExclusive: jest.fn(runExclusive) };
    const cron = new HeldActionSweepCronService(
        { sweepWaiting } as never,
        { finishLeftBehind } as never,
        lock as never,
    );
    return { cron, lock, sweepWaiting, finishLeftBehind };
}

describe('HeldActionSweepCronService', () => {
    it('runs one pass every 15 minutes, under its own lock', async () => {
        const { cron, lock, sweepWaiting, finishLeftBehind } = makeCron((_key, run) => run());

        await cron.sweep();

        expect(lock.runExclusive.mock.calls[0][0]).toBe(HELD_ACTION_SWEEP_LOCK_KEY);
        expect(sweepWaiting).toHaveBeenCalledTimes(1);
        expect(finishLeftBehind).toHaveBeenCalledTimes(1);
        const schedule = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', cron.sweep);
        expect(schedule.cronTime).toBe('0 */15 * * * *');
    });

    it('does nothing while another instance holds the lock', async () => {
        const { cron, sweepWaiting } = makeCron(async () => undefined);

        await cron.sweep();

        expect(sweepWaiting).not.toHaveBeenCalled();
    });

    it('finishes what was left behind although the waiting ones could not be read', async () => {
        const { cron, sweepWaiting, finishLeftBehind } = makeCron((_key, run) => run());
        sweepWaiting.mockRejectedValueOnce(new Error('db down'));

        await expect(cron.sweep()).resolves.toBeUndefined();

        expect(finishLeftBehind).toHaveBeenCalledTimes(1);
    });
});
