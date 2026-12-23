import { describe, expect, it } from 'vitest';
import { parseCadence } from './schedule-cadence';

const every = (count: number, unit: string, at: string | null = null) => ({
    kind: 'every',
    unit,
    count,
    at,
});
const weekdays = (days: number[], at: string | null, weeks = 1) => ({
    kind: 'weekdays',
    weeks,
    days,
    at,
});

describe('parseCadence', () => {
    it.each([
        ['* * * * *', every(1, 'minutes')],
        ['*/5 * * * *', every(5, 'minutes')],
        ['0 * * * *', every(1, 'hours')],
        ['30 * * * *', { ...every(1, 'hours'), minute: 30 }],
        ['0 */6 * * *', every(6, 'hours')],
        ['17 */2 * * *', { ...every(2, 'hours'), minute: 17 }],
        ['5 9 * * *', every(1, 'days', '09:05')],
        ['0 9 * * 1', weekdays([1], '09:00')],
        ['0 9 * * 7', weekdays([0], '09:00')],
        ['0 9 * * 1-5', weekdays([1, 2, 3, 4, 5], '09:00')],
        ['0 2 * * 0,3,6,7', weekdays([3, 6, 0], '02:00')],
        ['0 9 15 * *', { kind: 'monthDay', day: 15, at: '09:00' }],
    ])('reads the cron expression %s', (raw, expected) => {
        expect(parseCadence(raw)).toEqual(expected);
    });

    it.each([
        ['FREQ=DAILY;INTERVAL=1', every(1, 'days')],
        ['FREQ=DAILY;BYHOUR=9;BYMINUTE=30', every(1, 'days', '09:30')],
        ['RRULE:FREQ=HOURLY;INTERVAL=4', every(4, 'hours')],
        ['FREQ=HOURLY;INTERVAL=4;BYMINUTE=0', every(4, 'hours')],
        ['FREQ=HOURLY;INTERVAL=2;BYMINUTE=17', { ...every(2, 'hours'), minute: 17 }],
        ['FREQ=WEEKLY;BYHOUR=9;BYMINUTE=0;BYDAY=MO', weekdays([1], '09:00')],
        ['FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO', weekdays([1, 0], null, 2)],
        [
            'FREQ=MONTHLY;BYHOUR=8;BYMINUTE=0;BYMONTHDAY=31',
            { kind: 'monthDay', day: 31, at: '08:00' },
        ],
    ])('reads the recurrence rule %s', (raw, expected) => {
        expect(parseCadence(raw)).toEqual(expected);
    });

    it.each([
        ['manual', { kind: 'manual' }],
        ['every_8_hours', every(8, 'hours')],
        ['monthly', every(1, 'months')],
        ['45m', every(45, 'minutes')],
        ['120m', every(2, 'hours')],
        ['every 60 min', every(1, 'hours')],
        ['daily 08:30', every(1, 'days', '08:30')],
        ['weekdays 02:00', weekdays([1, 2, 3, 4, 5], '02:00')],
    ])('reads the stored interval %s', (raw, expected) => {
        expect(parseCadence(raw)).toEqual(expected);
    });

    it.each([
        '*/0 * * * *',
        '99 9 * * *',
        '0 9 * * 8',
        '0 9 1 * 1',
        '0 9 1 1 *',
        '0 9,17 * * *',
        'FREQ=YEARLY',
        'FREQ=DAILY;COUNT=3',
        'FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0',
        'FREQ=DAILY;BYHOUR=9',
        'FREQ=DAILY;BYMINUTE=17',
        'FREQ=HOURLY;BYMINUTE=60',
        'FREQ=HOURLY;BYMINUTE=0,30',
        'FREQ=HOURLY;BYDAY=MO;BYMINUTE=17',
        'FREQ=HOURLY;BYHOUR=9;BYMINUTE=17',
        'FREQ=WEEKLY;BYDAY=1MO',
        'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1',
        'null',
        '0m',
        'constructor',
    ])('leaves %s to the text of the API', (raw) => {
        expect(parseCadence(raw)).toBeNull();
    });
});
