import {
    effectiveRunTimeLimitSeconds,
    nextRunTimeLimitStepSeconds,
    runJobMaxDurationSeconds,
} from '@ever-works/contracts';
import {
    agentStuckAfterMs,
    isPastTimeLimit,
    isWithinTimeLimit,
    runReceiptFailure,
    runTimeLimitDefaults,
} from '../run-time-limit';

const MINUTE_MS = 60_000;

describe('the time limit of a run', () => {
    it('is the default for an Agent without its own', () => {
        expect(effectiveRunTimeLimitSeconds(null, 1800)).toBe(1800);
        expect(effectiveRunTimeLimitSeconds(undefined, 3600)).toBe(3600);
    });

    it('is the own limit of an Agent that has one, kept inside the allowed range', () => {
        expect(effectiveRunTimeLimitSeconds(7200, 1800)).toBe(7200);
        expect(effectiveRunTimeLimitSeconds(600, 1800)).toBe(600);
        expect(effectiveRunTimeLimitSeconds(5, 1800)).toBe(60);
        expect(effectiveRunTimeLimitSeconds(99_999, 1800)).toBe(14_400);
    });

    it('leaves the job room for the longest limit an Agent can have', () => {
        expect(runJobMaxDurationSeconds(1800)).toBe(14_700);
        expect(runJobMaxDurationSeconds(20_000)).toBe(20_300);
    });

    it('climbs one step at a time and stops at four hours', () => {
        expect(nextRunTimeLimitStepSeconds(1800)).toBe(3600);
        expect(nextRunTimeLimitStepSeconds(3600)).toBe(7200);
        expect(nextRunTimeLimitStepSeconds(5000)).toBe(7200);
        expect(nextRunTimeLimitStepSeconds(14_400)).toBeNull();
    });
});

describe('agentStuckAfterMs', () => {
    it('is the stuck timeout of the deployment for an Agent without its own limit', () => {
        expect(agentStuckAfterMs({ maxRunDurationSeconds: null })).toBe(60 * MINUTE_MS);
    });

    it('waits for a longer own limit and its margin, never less than the stuck timeout', () => {
        expect(agentStuckAfterMs({ maxRunDurationSeconds: 7200 })).toBe(125 * MINUTE_MS);
        expect(agentStuckAfterMs({ maxRunDurationSeconds: 600 })).toBe(60 * MINUTE_MS);
    });
});

describe('a started run against its time limit', () => {
    const startedAt = new Date('2026-12-28T09:00:00.000Z');
    const run = { startedAt, effectiveTimeoutSeconds: 3600 };
    const minutesIn = (minutes: number) => startedAt.getTime() + minutes * MINUTE_MS;

    it('is past it only after the margin', () => {
        expect(isWithinTimeLimit(run, minutesIn(64))).toBe(true);
        expect(isPastTimeLimit(run, minutesIn(64))).toBe(false);
        expect(isWithinTimeLimit(run, minutesIn(65))).toBe(false);
        expect(isPastTimeLimit(run, minutesIn(65))).toBe(true);
    });

    it('is neither without a start or without a limit', () => {
        for (const other of [
            { ...run, startedAt: null },
            { ...run, effectiveTimeoutSeconds: null },
        ]) {
            expect(isWithinTimeLimit(other, minutesIn(600))).toBe(false);
            expect(isPastTimeLimit(other, minutesIn(600))).toBe(false);
        }
    });
});

describe('runReceiptFailure', () => {
    const { scheduledSeconds, taskSeconds } = runTimeLimitDefaults();
    const failed = {
        status: 'failed' as const,
        failureCode: 'timeout' as const,
        effectiveTimeoutSeconds: taskSeconds,
        taskId: 'task-1' as string | null,
    };

    it('says nothing for a run without a reason, or one that did not fail', () => {
        expect(runReceiptFailure({ ...failed, failureCode: null }, null)).toBeNull();
        expect(runReceiptFailure({ ...failed, status: 'completed' }, null)).toBeNull();
    });

    it('names the default a Task run or a scheduled run was under', () => {
        expect(runReceiptFailure(failed, null)).toEqual({
            code: 'timeout',
            effectiveTimeoutSeconds: 3600,
            timeoutSource: 'default',
            defaultTimeoutSeconds: 3600,
        });
        const scheduled = {
            ...failed,
            taskId: null,
            effectiveTimeoutSeconds: scheduledSeconds,
        };
        expect(runReceiptFailure(scheduled, null)).toMatchObject({
            timeoutSource: 'default',
            defaultTimeoutSeconds: scheduledSeconds,
        });
    });

    it('names the Agent when the limit was its own', () => {
        const longer = { ...failed, effectiveTimeoutSeconds: 7200 };
        expect(runReceiptFailure(longer, 7200)?.timeoutSource).toBe('agent');
        expect(runReceiptFailure(longer, null)?.timeoutSource).toBe('agent');
        expect(runReceiptFailure(failed, taskSeconds)?.timeoutSource).toBe('agent');
    });

    it('keeps the reason of a run that had no limit', () => {
        const withoutLimit = {
            ...failed,
            failureCode: 'budget-stop' as const,
            effectiveTimeoutSeconds: null,
        };
        expect(runReceiptFailure(withoutLimit, 7200)).toEqual({
            code: 'budget-stop',
            effectiveTimeoutSeconds: null,
            timeoutSource: null,
            defaultTimeoutSeconds: null,
        });
    });
});
