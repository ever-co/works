import { describe, expect, it } from 'vitest';
import {
    longerTimeLimits,
    minutesToSeconds,
    secondsToMinutes,
    timeLimitInForce,
} from './agent-time-limit.shared';

const DEFAULTS = { scheduledSeconds: 1800, taskSeconds: 3600 };

describe('the time limit of an Agent', () => {
    it('is the default of the run unless the Agent has its own', () => {
        const none = { ownSeconds: null, defaults: DEFAULTS };
        expect(timeLimitInForce(none, 'scheduled')).toBe(1800);
        expect(timeLimitInForce(none, 'task')).toBe(3600);

        const own = { ownSeconds: 7200, defaults: DEFAULTS };
        expect(timeLimitInForce(own, 'scheduled')).toBe(7200);
        expect(timeLimitInForce(own, 'task')).toBe(7200);
    });

    it('offers only longer steps, up to four hours', () => {
        const none = { ownSeconds: null, defaults: DEFAULTS };
        expect(longerTimeLimits(none, 'scheduled')).toEqual([3600, 7200, 14_400]);
        expect(longerTimeLimits(none, 'task')).toEqual([7200, 14_400]);
        expect(longerTimeLimits({ ...none, ownSeconds: 14_400 }, 'task')).toEqual([]);
    });

    it('offers no step that would shorten the other kind of run', () => {
        const shortSchedule = {
            ownSeconds: null,
            defaults: { scheduledSeconds: 600, taskSeconds: 3600 },
        };
        expect(longerTimeLimits(shortSchedule, 'scheduled')).toEqual([3600, 7200, 14_400]);
    });

    it('is typed in minutes and kept in seconds', () => {
        expect(secondsToMinutes(7200)).toBe(120);
        expect(secondsToMinutes(null)).toBeNull();
        expect(secondsToMinutes(undefined)).toBeNull();
        expect(minutesToSeconds(1.5)).toBe(90);
        expect(minutesToSeconds(null)).toBeNull();
    });
});
