import { describe, expect, it } from 'vitest';
import { dateInputOf, dateTimeInputOf, instantOfInput } from './zoned-input';

const TOKYO = 'Asia/Tokyo';
const BERLIN = 'Europe/Berlin';
const NEW_YORK = 'America/New_York';

describe('a date or time field in the zone of the page', () => {
    it('shows an instant on the clock of that zone', () => {
        expect(dateTimeInputOf('2026-12-28T00:30:00.000Z', TOKYO)).toBe('2026-12-28T09:30');
        expect(dateTimeInputOf('2026-12-28T00:30:00.000Z', 'UTC')).toBe('2026-12-28T00:30');
        expect(dateInputOf('2026-12-28T20:00:00.000Z', TOKYO)).toBe('2026-12-29');
    });

    it('stays empty without a usable date', () => {
        expect(dateTimeInputOf(null, TOKYO)).toBe('');
        expect(dateTimeInputOf('soon', TOKYO)).toBe('');
        expect(instantOfInput('', TOKYO)).toBeNull();
        expect(instantOfInput('soon', TOKYO)).toBeNull();
    });

    it.each([TOKYO, BERLIN, NEW_YORK, 'UTC', 'Asia/Kathmandu'])(
        'reads back in %s what it showed',
        (zone) => {
            const iso = '2026-07-01T05:45:00.000Z';
            const shown = dateTimeInputOf(iso, zone);
            expect(instantOfInput(shown, zone)?.toISOString()).toBe(iso);
        },
    );

    it('moves a time that summer time skips to after the gap', () => {
        const berlin = instantOfInput('2026-03-29T02:30', BERLIN);
        expect(berlin?.toISOString()).toBe('2026-03-29T01:30:00.000Z');
        const newYork = instantOfInput('2026-03-08T02:30', NEW_YORK);
        expect(newYork?.toISOString()).toBe('2026-03-08T07:30:00.000Z');
    });

    it('takes the first of two equal clock times', () => {
        const berlin = instantOfInput('2026-10-25T02:30', BERLIN);
        expect(berlin?.toISOString()).toBe('2026-10-25T00:30:00.000Z');
    });

    it('is the browser zone when the page has none', () => {
        const typed = '2026-07-01T09:15';
        expect(instantOfInput(typed)?.getTime()).toBe(new Date(typed).getTime());
    });
});
