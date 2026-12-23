import {
    computeNextHeartbeat,
    isScheduledCadence,
    nextHeartbeatAfterBudgetRefusal,
} from '../heartbeat-cron';

describe('computeNextHeartbeat', () => {
    it('returns null for null / manual cadence', () => {
        expect(computeNextHeartbeat(null)).toBeNull();
        expect(computeNextHeartbeat('manual')).toBeNull();
    });

    it('returns null for unparseable cadence', () => {
        expect(computeNextHeartbeat('not a cron')).toBeNull();
        expect(computeNextHeartbeat('* * *')).toBeNull();
        expect(computeNextHeartbeat('60 * * * *')).toBeNull();
    });

    it('rounds "from" UP to the next whole minute and then matches the cron', () => {
        // "from" is 2026-05-26 12:34:17 UTC — next match for "*/5" is 12:35
        const from = new Date(Date.UTC(2026, 4, 26, 12, 34, 17));
        const next = computeNextHeartbeat('*/5 * * * *', from);
        expect(next?.toISOString()).toBe('2026-05-26T12:35:00.000Z');
    });

    it('never returns a value at or before "from" (advances even when "from" is exactly on the minute)', () => {
        const from = new Date(Date.UTC(2026, 4, 26, 12, 30, 0));
        const next = computeNextHeartbeat('*/15 * * * *', from);
        // 12:30 itself would match — but we must advance, so next is 12:45
        expect(next?.toISOString()).toBe('2026-05-26T12:45:00.000Z');
    });

    it('handles per-hour cadence ("0 * * * *")', () => {
        const from = new Date(Date.UTC(2026, 4, 26, 12, 0, 30));
        const next = computeNextHeartbeat('0 * * * *', from);
        expect(next?.toISOString()).toBe('2026-05-26T13:00:00.000Z');
    });

    it('handles daily cadence ("0 9 * * *")', () => {
        const from = new Date(Date.UTC(2026, 4, 26, 9, 0, 1));
        const next = computeNextHeartbeat('0 9 * * *', from);
        expect(next?.toISOString()).toBe('2026-05-27T09:00:00.000Z');
    });

    it('handles weekday cadence ("0 9 * * 1" = Monday 09:00 UTC)', () => {
        // 2026-05-26 is a Tuesday → next Monday 09:00 UTC is 2026-06-01
        const from = new Date(Date.UTC(2026, 4, 26, 12, 0, 0));
        const next = computeNextHeartbeat('0 9 * * 1', from);
        expect(next?.toISOString()).toBe('2026-06-01T09:00:00.000Z');
    });
});

describe('isScheduledCadence', () => {
    it('is false for the cadences that never schedule a heartbeat', () => {
        expect(isScheduledCadence(null)).toBe(false);
        expect(isScheduledCadence(undefined)).toBe(false);
        expect(isScheduledCadence('')).toBe(false);
        expect(isScheduledCadence('manual')).toBe(false);
    });

    it('is true for any cron string, readable or not', () => {
        expect(isScheduledCadence('*/5 * * * *')).toBe(true);
        expect(isScheduledCadence('0 9 29 2 *')).toBe(true);
        expect(isScheduledCadence('not a cron')).toBe(true);
    });
});

describe('nextHeartbeatAfterBudgetRefusal', () => {
    const REFUSED_AT_TEN = new Date('2026-12-22T10:00:00.000Z');
    const SECONDS_LATER = new Date('2026-12-22T10:00:20.000Z');
    const FAR_PERIOD_END = new Date('2027-01-01T00:00:00.000Z');

    it('waits an hour after a refused slot of a five-minute cadence', () => {
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            REFUSED_AT_TEN,
            FAR_PERIOD_END,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T11:00:00.000Z');
    });

    it('makes at most 24 refused runs a day on a five-minute cadence', () => {
        let slot = REFUSED_AT_TEN;
        let attempts = 0;
        const dayLater = REFUSED_AT_TEN.getTime() + 24 * 60 * 60_000;
        while (slot.getTime() < dayLater) {
            attempts += 1;
            const now = new Date(slot.getTime() + 20_000);
            const next = nextHeartbeatAfterBudgetRefusal('*/5 * * * *', slot, FAR_PERIOD_END, now);
            if (!next) throw new Error('lost the schedule');
            slot = next;
        }
        expect(attempts).toBe(24);
    });

    it.each([
        ['an hourly', '0 * * * *', '2026-12-22T11:00:00.000Z'],
        ['a two-hourly', '0 */2 * * *', '2026-12-22T12:00:00.000Z'],
        ['a daily', '0 9 * * *', '2026-12-23T09:00:00.000Z'],
    ])('keeps the rhythm of %s cadence', (_label, cadence, expected) => {
        const next = nextHeartbeatAfterBudgetRefusal(
            cadence,
            REFUSED_AT_TEN,
            FAR_PERIOD_END,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe(expected);
        expect(next?.toISOString()).toBe(
            computeNextHeartbeat(cadence, SECONDS_LATER)?.toISOString(),
        );
    });

    it('is never later than the first slot of the next budget period', () => {
        const periodEnd = new Date('2026-12-22T10:20:00.000Z');
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            REFUSED_AT_TEN,
            periodEnd,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T10:20:00.000Z');
    });

    it('takes the first slot after a period that ends between two slots', () => {
        const periodEnd = new Date('2026-12-22T10:17:30.000Z');
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            REFUSED_AT_TEN,
            periodEnd,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T10:20:00.000Z');
    });

    it('takes the next slot when the refused slot is more than an hour old', () => {
        const longOverdue = new Date('2026-12-22T07:00:00.000Z');
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            longOverdue,
            FAR_PERIOD_END,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T10:05:00.000Z');
    });

    it('takes the next slot when the period has already ended', () => {
        const endedPeriod = new Date('2026-12-22T10:00:10.000Z');
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            REFUSED_AT_TEN,
            endedPeriod,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T10:05:00.000Z');
    });

    it('waits the hour when the period end is unknown', () => {
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            REFUSED_AT_TEN,
            null,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T11:00:00.000Z');
    });

    it('answers null for a manual or missing cadence, like computeNextHeartbeat', () => {
        expect(
            nextHeartbeatAfterBudgetRefusal(
                'manual',
                REFUSED_AT_TEN,
                FAR_PERIOD_END,
                SECONDS_LATER,
            ),
        ).toBeNull();
        expect(
            nextHeartbeatAfterBudgetRefusal(null, REFUSED_AT_TEN, FAR_PERIOD_END, SECONDS_LATER),
        ).toBeNull();
    });

    it('takes the next slot when the refused slot is not a date', () => {
        const next = nextHeartbeatAfterBudgetRefusal(
            '*/5 * * * *',
            new Date('not a date'),
            FAR_PERIOD_END,
            SECONDS_LATER,
        );
        expect(next?.toISOString()).toBe('2026-12-22T10:05:00.000Z');
    });
});
