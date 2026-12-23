import * as cronMatcher from '../../missions/cron-matcher';
import { matchesParsedCron, parseCron, type ParsedCron } from '../../missions/cron-matcher';
import { computeNextHeartbeat } from '../heartbeat-cron';

const DEFAULT_LOOKAHEAD_MINUTES = 60 * 24 * 400;
// Stepping through every minute is slow, so the large sample keeps a short
// window; its starts sit on month ends, so each window still crosses one.
// The fixed schedules below use the full window.
const SAMPLE_LOOKAHEAD_MINUTES = 60 * 24 * 4;
const SAMPLE_SIZE = 3000;

/** The search as it ran before: every minute in turn, up to the window. */
function minuteByMinute(cadence: string, from: Date, maxLookaheadMinutes: number): Date | null {
    let parsed: ParsedCron;
    try {
        parsed = parseCron(cadence);
    } catch {
        return null;
    }
    const cursor = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
    for (let i = 0; i < maxLookaheadMinutes; i++) {
        if (matchesParsedCron(parsed, cursor)) return cursor;
        cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
    }
    return null;
}

/** A small seeded generator, so every run checks the same schedules. */
function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

const MINUTES = ['*', '*/5', '0', '30', '0,30', '15-45/15', '59', '*/7'];
const HOURS = ['*', '9', '0', '23', '*/6', '9-17', '0,12', '3'];
const DAYS_OF_MONTH = ['*', '*', '1', '13', '15', '28', '29', '30', '31', '1-7', '*/10', '32'];
const MONTHS = ['*', '*', '2', '3', '10', '1,7', '*/3', 'JAN', 'FEB', 'DEC', '4-6'];
const DAYS_OF_WEEK = ['*', '*', '0', '1', '5', '7', 'FRI', 'MON-FRI', 'SAT,SUN'];

/** Month ends, 29 February, a year end and the summer time changes. */
const STARTS = [
    '2026-01-31T23:59:30.000Z',
    '2026-02-28T23:59:59.000Z',
    '2026-03-08T06:59:00.000Z',
    '2026-03-29T00:59:00.000Z',
    '2026-04-30T23:59:00.000Z',
    '2026-10-25T00:30:00.000Z',
    '2026-11-01T05:59:00.000Z',
    '2026-12-22T21:41:17.250Z',
    '2026-12-31T23:59:59.999Z',
    '2027-06-30T23:00:00.000Z',
    '2028-02-28T12:00:00.000Z',
    '2028-02-29T23:59:00.000Z',
].map((iso) => new Date(iso));

function sameTime(left: Date | null, right: Date | null): boolean {
    if (left === null || right === null) return left === right;
    return left.getTime() === right.getTime();
}

function describeCase(cadence: string, from: Date, found: Date | null): string {
    return `${cadence} from ${from.toISOString()}: ${found?.toISOString() ?? 'none'}`;
}

describe('computeNextHeartbeat: the next run of a schedule', () => {
    it('finds the same next run as stepping through every minute, for a few thousand schedules', () => {
        const random = seeded(20261222);
        const pick = (values: string[]): string => values[Math.floor(random() * values.length)];
        const differences: string[] = [];

        for (let i = 0; i < SAMPLE_SIZE; i++) {
            const cadence = [
                pick(MINUTES),
                pick(HOURS),
                pick(DAYS_OF_MONTH),
                pick(MONTHS),
                pick(DAYS_OF_WEEK),
            ].join(' ');
            const start = STARTS[Math.floor(random() * STARTS.length)];
            const offsetMs =
                Math.floor(random() * 3 * 24 * 60) * 60_000 + Math.floor(random() * 60_000);
            const from = new Date(start.getTime() + offsetMs);

            const expected = minuteByMinute(cadence, from, SAMPLE_LOOKAHEAD_MINUTES);
            const found = computeNextHeartbeat(cadence, from, SAMPLE_LOOKAHEAD_MINUTES);

            if (!sameTime(expected, found)) {
                differences.push(describeCase(cadence, from, found));
            }
        }

        expect(differences).toEqual([]);
    });

    it.each([
        '0 0 29 2 *',
        '0 9 31 * *',
        '30 23 28-31 * *',
        '0 0 1 3 *',
        '0 2 * 3 SUN',
        '0 1 * 10 0',
        '0 9 1 * MON',
        '0 12 29 2 1',
        '15 3 * * *',
        '0 0 1 1 *',
    ])(
        'finds the same next run for %s around month ends, 29 February and the summer time change',
        (cadence) => {
            const differences = STARTS.filter((from) => {
                const expected = minuteByMinute(cadence, from, DEFAULT_LOOKAHEAD_MINUTES);
                const found = computeNextHeartbeat(cadence, from, DEFAULT_LOOKAHEAD_MINUTES);
                return !sameTime(expected, found);
            }).map((from) =>
                describeCase(
                    cadence,
                    from,
                    computeNextHeartbeat(cadence, from, DEFAULT_LOOKAHEAD_MINUTES),
                ),
            );

            expect(differences).toEqual([]);
        },
    );

    it('finds 29 February when it falls inside the window', () => {
        const found = computeNextHeartbeat('0 0 29 2 *', new Date('2027-06-01T00:00:00.000Z'));

        expect(found?.toISOString()).toBe('2028-02-29T00:00:00.000Z');
    });

    it('finds 29 February more than 400 days away', () => {
        const found = computeNextHeartbeat('0 9 29 2 *', new Date('2026-12-23T03:00:00.000Z'));

        expect(found?.toISOString()).toBe('2028-02-29T09:00:00.000Z');
    });

    it('finds 29 February across a century year that has none', () => {
        const found = computeNextHeartbeat('0 0 29 2 *', new Date('2096-03-01T00:00:00.000Z'));

        expect(found?.toISOString()).toBe('2104-02-29T00:00:00.000Z');
    });

    it('keeps a window the caller gives, for 29 February too', () => {
        const window = 60 * 24 * 400;

        expect(
            computeNextHeartbeat('0 9 29 2 *', new Date('2026-12-23T03:00:00.000Z'), window),
        ).toBeNull();
    });

    it.each(['0 0 30 2 *', '0 0 31 2 *', '0 0 31 4,6,9,11 *'])(
        'answers no next run for %s, which never comes',
        (cadence) => {
            expect(computeNextHeartbeat(cadence, new Date('2026-12-22T21:41:00.000Z'))).toBeNull();
        },
    );

    it('stops at the end of the window as before', () => {
        const from = new Date('2026-12-22T21:41:00.000Z');
        const window = 60 * 24 * 10;

        expect(computeNextHeartbeat('0 9 1 * *', from, window)).toEqual(
            new Date('2027-01-01T09:00:00.000Z'),
        );
        expect(computeNextHeartbeat('0 9 2 1 *', from, window)).toBeNull();
        expect(minuteByMinute('0 9 2 1 *', from, window)).toBeNull();
    });

    describe('work done per search', () => {
        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('reads the schedule once, however far its next run is', () => {
            const parse = jest.spyOn(cronMatcher, 'parseCron');

            computeNextHeartbeat('0 9 1 * *', new Date('2026-12-22T21:41:00.000Z'));

            expect(parse).toHaveBeenCalledTimes(1);
        });

        it('looks at a day whose date cannot match once, not at each of its minutes', () => {
            const dayChecks = jest.spyOn(cronMatcher, 'matchesParsedCronDay');
            const minuteChecks = jest.spyOn(cronMatcher, 'matchesParsedCron');

            const found = computeNextHeartbeat('0 0 30 2 *', new Date('2026-12-22T21:41:00.000Z'));

            expect(found).toBeNull();
            expect(minuteChecks).not.toHaveBeenCalled();
            expect(dayChecks.mock.calls.length).toBeGreaterThan(0);
            expect(dayChecks.mock.calls.length).toBeLessThanOrEqual(401);
        });

        it('looks at each day once on the way to a 29 February eight years away', () => {
            const dayChecks = jest.spyOn(cronMatcher, 'matchesParsedCronDay');

            computeNextHeartbeat('0 0 29 2 *', new Date('2096-03-01T00:00:00.000Z'));

            expect(dayChecks.mock.calls.length).toBeLessThanOrEqual(366 * 8 + 1);
        });
    });
});
