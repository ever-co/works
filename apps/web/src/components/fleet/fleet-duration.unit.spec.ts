import { describe, expect, it } from 'vitest';
import { formatSince } from './cloud/cloud.shared';
import { formatCommandDuration } from './commands/commands.shared';
import { fleetDuration } from './fleet-duration.shared';
import { formatRuntime } from './machine/machine-actions.shared';
import { formatWaited } from './runners/runners.shared';
import { formatRunDuration } from './schedules/schedules.shared';
import { shortSpan } from './sessions/sessions-status.shared';
import { sessionElapsed } from './sessions/sessions.shared';
import { taskComputerAgo } from './tasks/task-fleet-block.shared';
import { usageAge } from './usage/usage.shared';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function before(ms: number): string {
    return new Date(NOW - ms).toISOString();
}

/** One duration of every kind the Fleet pages show. */
function everyDuration(locale: string): Record<string, string | null> {
    return {
        cloudComputer: formatSince(before(3 * DAY + 7 * HOUR), locale, NOW),
        command: formatCommandDuration(1_250, locale),
        process: formatRuntime(2 * 3600, locale),
        job: formatWaited(before(7 * 60_000), locale, NOW),
        scheduledRun: formatRunDuration(14 * 60_000 + 2_000, locale),
        longScheduledRun: formatRunDuration(2 * HOUR + 5 * 60_000, locale),
        state: shortSpan(42_000, locale),
        session: sessionElapsed(
            { startedAt: before(HOUR + 5 * 60_000), createdAt: before(DAY), endedAt: null },
            new Date(NOW),
            locale,
        ),
        task: taskComputerAgo(before(10_000), NOW, locale),
        usage: usageAge(before(2 * DAY), NOW, locale),
    };
}

describe('durations on the Fleet pages', () => {
    it('keep the international symbols in English', () => {
        expect(everyDuration('en')).toEqual({
            cloudComputer: '3 d 7 h',
            command: '1.3 s',
            process: '2 h',
            job: '7 min',
            scheduledRun: '14 min 02 s',
            longScheduledRun: '2 h 05 min',
            state: '42 s',
            session: '1 h 05 min',
            task: '< 1 min',
            usage: '2 d',
        });
    });

    it('use the units of the language of the page', () => {
        expect(everyDuration('ru')).toEqual({
            cloudComputer: '3 дн. 7 ч',
            command: '1,3 с',
            process: '2 ч',
            job: '7 мин',
            scheduledRun: '14 мин 02 с',
            longScheduledRun: '2 ч 05 мин',
            state: '42 с',
            session: '1 ч 05 мин',
            task: '< 1 мин',
            usage: '2 дн.',
        });
    });

    it.each([
        ['de', '5 Min.'],
        ['ja', '5 分'],
        ['tr', '5 dk.'],
        ['ar', '5 د'],
    ])('are written the way %s does it', (locale, text) => {
        expect(fleetDuration(5, 'minute', locale)).toBe(text);
    });

    it('keep the number of two days in Arabic', () => {
        expect(fleetDuration(2, 'day', 'ar')).toBe('2 ي');
    });
});
