import { RRule } from 'rrule';
import { createSlotFinder } from '../recurrence-slots';

/**
 * The slots of a repeat rule: the ones `rrule` gives, and an end to the search
 * once the calendar and the clock have nothing new to offer.
 */

const STARTS = [
    '2026-12-31T23:59:00Z',
    '2027-01-03T10:20:00Z',
    '2028-02-29T09:00:00Z',
    '2099-12-31T08:30:00Z',
];

type SlotFinder = ReturnType<typeof createSlotFinder>;

function ruleFrom(text: string, start: string): RRule {
    const options = RRule.parseString(text);
    options.dtstart ??= new Date(start);
    options.bysecond ??= 0;
    return new RRule(options);
}

/** Up to `count` answers in a row, each searched from the one before. */
function walk(next: SlotFinder, start: string, count: number): string[] {
    const slots: string[] = [];
    let cursor = new Date(start);
    while (slots.length < count) {
        const slot = next(cursor);
        if (!slot) {
            break;
        }
        slots.push(slot.toISOString());
        cursor = slot;
    }
    return slots;
}

/** Fails a search that reads the calendar more often than a complete one has to. */
function limitCalendarReads(limit: number): void {
    const read = Date.UTC;
    let reads = 0;
    jest.spyOn(Date, 'UTC').mockImplementation((...parts) => {
        reads += 1;
        if (reads > limit) {
            throw new Error(`Read the calendar more than ${limit} times`);
        }
        return read(...parts);
    });
}

describe('createSlotFinder', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('gives the slots rrule gives', () => {
        const rules = [
            'FREQ=YEARLY',
            'FREQ=YEARLY;INTERVAL=20',
            'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29',
            'FREQ=YEARLY;BYDAY=MO;BYWEEKNO=53',
            'FREQ=YEARLY;BYWEEKNO=1,-1;WKST=SU',
            'FREQ=YEARLY;BYYEARDAY=366,-366,100',
            'FREQ=YEARLY;BYDAY=20MO,-1FR',
            'FREQ=YEARLY;BYMONTH=3,11;BYDAY=2SU,1SU;BYHOUR=2',
            'FREQ=YEARLY;BYMONTH=1,7;BYDAY=MO,TU;BYSETPOS=1,-1,99',
            'FREQ=YEARLY;BYEASTER=-2',
            'FREQ=MONTHLY',
            'FREQ=MONTHLY;INTERVAL=18;BYMONTHDAY=31',
            'FREQ=MONTHLY;BYMONTHDAY=-1,15;BYHOUR=17,9',
            'FREQ=MONTHLY;BYDAY=5FR,-1MO',
            'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;BYHOUR=9',
            'FREQ=WEEKLY;INTERVAL=3;BYDAY=TU,SU',
            'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU',
            'FREQ=WEEKLY;BYWEEKNO=52,53,1;BYDAY=SA,SU',
            'FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=2;BYHOUR=8,20',
            'FREQ=DAILY;INTERVAL=45;BYMONTH=6,12',
            'FREQ=DAILY;BYMONTHDAY=13;BYDAY=FR',
            'FREQ=DAILY;BYHOUR=17,9;BYMINUTE=30,0;BYSETPOS=2,-1',
            'FREQ=DAILY;BYHOUR=9;COUNT=2',
            'FREQ=DAILY;BYHOUR=9;UNTIL=20270105T090000Z',
            'FREQ=HOURLY;INTERVAL=5;BYDAY=SA',
            'FREQ=HOURLY;INTERVAL=36;BYDAY=TU,SA;BYMINUTE=0,45',
            'FREQ=MINUTELY;INTERVAL=7;BYHOUR=9,14',
            'FREQ=MINUTELY;INTERVAL=1441;BYDAY=MO',
            'FREQ=SECONDLY;INTERVAL=90;BYHOUR=3;BYSECOND=0,30',
        ];

        it.each(rules)('%s', (text) => {
            for (const start of STARTS) {
                const rule = ruleFrom(text, start);

                const slots = walk(createSlotFinder(rule), start, 6);

                const expected = walk((cursor) => rule.after(cursor), start, 6);
                expect(slots).toEqual(expected);
            }
        });

        it('for every week number of every kind of year', () => {
            const kindsOfYear = { from: '1994-12-31T12:00:00Z', years: 28 };
            for (const weekStart of ['MO', 'TH', 'SU']) {
                for (const week of [1, 2, 51, 52, 53, -1, -52, -53]) {
                    const text = `FREQ=YEARLY;BYWEEKNO=${week};WKST=${weekStart};BYHOUR=12;BYMINUTE=0`;
                    const rule = ruleFrom(text, kindsOfYear.from);
                    const days = 7 * kindsOfYear.years;

                    const slots = walk(createSlotFinder(rule), kindsOfYear.from, days);

                    const all = rule.all((_, index) => index <= days).slice(0, days + 1);
                    const later = all.filter((slot) => slot > new Date(kindsOfYear.from));
                    const expected = later.slice(0, days).map((slot) => slot.toISOString());
                    expect(slots).toEqual(expected);
                }
            }
        });

        it('for a rule that names its start and its zone', () => {
            const text =
                'DTSTART;TZID=America/New_York:20260301T093000\nRRULE:FREQ=WEEKLY;BYDAY=MO,SA';
            const rule = ruleFrom(text, STARTS[0]);

            const slots = walk(createSlotFinder(rule), '2026-03-02T00:00:00Z', 8);

            const expected = walk((cursor) => rule.after(cursor), '2026-03-02T00:00:00Z', 8);
            expect(slots).toHaveLength(8);
            expect(slots).toEqual(expected);
        });
    });

    it('finds a 29 February on the other side of a year without one', () => {
        const start = '2096-03-01T00:00:00Z';
        const rule = ruleFrom('FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29;BYHOUR=9;BYMINUTE=0', start);

        const slots = walk(createSlotFinder(rule), start, 2);

        expect(slots).toEqual(['2104-02-29T09:00:00.000Z', '2108-02-29T09:00:00.000Z']);
    });

    it('finds a slot that is centuries away', () => {
        const start = '2100-06-01T00:00:00Z';
        const rule = ruleFrom('FREQ=YEARLY;INTERVAL=100;BYMONTH=2;BYMONTHDAY=29', start);

        const slots = walk(createSlotFinder(rule), start, 2);

        expect(slots).toEqual(['2400-02-29T00:00:00.000Z', '2800-02-29T00:00:00.000Z']);
    });

    it('finds the first day it allows from any hour of another one', () => {
        const wednesdayNoon = '2026-12-23T12:00:00Z';
        const text = 'FREQ=MINUTELY;INTERVAL=30;BYHOUR=9,10;BYMINUTE=0,30;BYDAY=MO';
        const rule = ruleFrom(text, wednesdayNoon);

        const slots = walk(createSlotFinder(rule), wednesdayNoon, 2);

        expect(slots).toEqual(['2026-12-28T09:00:00.000Z', '2026-12-28T09:30:00.000Z']);
    });

    it('takes the days before the search in one step each', () => {
        const start = '2026-12-23T10:00:30Z';
        const text = 'DTSTART:19700101T000000Z\nRRULE:FREQ=MINUTELY;INTERVAL=7;COUNT=9000000';
        const rule = ruleFrom(text, start);
        limitCalendarReads(200_000);

        const slots = walk(createSlotFinder(rule), start, 2);

        expect(slots).toEqual(['2026-12-23T10:07:00.000Z', '2026-12-23T10:14:00.000Z']);
    });

    it('moves only the slots close to the search to the zone of the rule', () => {
        const start = '2026-12-31T12:00:00Z';
        const text =
            'DTSTART;TZID=America/New_York:20260101T000000\n' +
            'RRULE:FREQ=YEARLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;BYHOUR=0,6,12,18';
        const rule = ruleFrom(text, start);
        const expected = walk((cursor) => rule.after(cursor), start, 2);
        const moves = jest.spyOn(RRule.prototype, 'all');

        const slots = walk(createSlotFinder(rule), start, 2);

        expect(slots).toEqual(expected);
        expect(moves.mock.calls.length).toBeLessThan(20);
    });

    describe('ends the search', () => {
        const rulesWithoutDate = [
            ['a day the calendar does not have', 'FREQ=MINUTELY;BYMONTH=2;BYMONTHDAY=30'],
            ['weekdays with and without a number', 'FREQ=MONTHLY;BYDAY=MO,1TU'],
            ['a month the interval passes by', 'FREQ=MONTHLY;INTERVAL=12;BYMONTH=6'],
            ['a weekday the interval passes by', 'FREQ=DAILY;INTERVAL=7;BYDAY=MO'],
            ['an hour the interval passes by', 'FREQ=HOURLY;INTERVAL=2;BYHOUR=9'],
            ['a second the clock does not have', 'FREQ=SECONDLY;BYSECOND=75'],
            ['a position after the last slot', 'FREQ=DAILY;BYHOUR=9,17;BYSETPOS=3'],
            ['an interval that goes back', 'FREQ=DAILY;INTERVAL=-1'],
        ];

        it.each(rulesWithoutDate)('for %s', (_, text) => {
            const rule = ruleFrom(text, '2026-12-23T10:00:00Z');
            limitCalendarReads(200_000);

            const slot = createSlotFinder(rule)(new Date('2026-12-23T10:00:00Z'));

            expect(slot).toBeNull();
        });
    });
});
