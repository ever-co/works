import { guestStartsPerHour, guestStartTriesPerHour } from './guest-start-limit.service';

describe('guest start limits', () => {
    it('allows 5 starts and 20 tries an hour unless the operator says otherwise', () => {
        expect(guestStartsPerHour({})).toBe(5);
        expect(guestStartTriesPerHour({})).toBe(20);
    });

    it('takes the numbers of the operator', () => {
        const env = { ANONYMOUS_STARTS_PER_HOUR: '12', ANONYMOUS_START_TRIES_PER_HOUR: ' 40 ' };
        expect(guestStartsPerHour(env)).toBe(12);
        expect(guestStartTriesPerHour(env)).toBe(40);
    });

    it.each(['', '0', '-1', '2.5', 'many', 'Infinity', '1e3', '99999999999999999999'])(
        'keeps the default for %j, so a typo never switches the limit off',
        (value) => {
            const env = { ANONYMOUS_STARTS_PER_HOUR: value, ANONYMOUS_START_TRIES_PER_HOUR: value };
            expect(guestStartsPerHour(env)).toBe(5);
            expect(guestStartTriesPerHour(env)).toBe(20);
        },
    );

    it('never allows fewer tries than starts', () => {
        expect(guestStartTriesPerHour({ ANONYMOUS_STARTS_PER_HOUR: '30' })).toBe(30);
        expect(guestStartTriesPerHour({ ANONYMOUS_START_TRIES_PER_HOUR: '3' })).toBe(5);
    });
});
