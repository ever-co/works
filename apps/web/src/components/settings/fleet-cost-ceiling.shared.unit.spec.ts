import { describe, expect, it } from 'vitest';
import {
    centsToUsdInput,
    formatCeilingCents,
    readTypedCeiling,
    usdInputToCents,
} from './fleet-cost-ceiling.shared';

/**
 * Fleet cost accounting (EW-777) — the ceiling editors' dollar ⇄ cent
 * conversions. The API refuses fractional, zero and oversize cents, so
 * the form must turn a typed figure into exactly what the API accepts —
 * or say why it cannot — before sending anything.
 */
describe('usdInputToCents', () => {
    it('turns a dollar figure into whole cents, tolerating a leading $', () => {
        expect(usdInputToCents('12.50')).toBe(1250);
        expect(usdInputToCents('$25')).toBe(2500);
        expect(usdInputToCents(' 0.01 ')).toBe(1);
        // Half a cent rounds to the nearest whole cent.
        expect(usdInputToCents('0.125')).toBe(13);
    });

    it('reads an empty field as "clear the ceiling" (null)', () => {
        expect(usdInputToCents('')).toBeNull();
        expect(usdInputToCents('   ')).toBeNull();
    });

    it('refuses what the API would refuse (undefined), never clamping', () => {
        expect(usdInputToCents('abc')).toBeUndefined();
        expect(usdInputToCents('0')).toBeUndefined();
        expect(usdInputToCents('-5')).toBeUndefined();
        expect(usdInputToCents('0.001')).toBeUndefined();
        expect(usdInputToCents('100001')).toBeUndefined();
    });
});

describe('centsToUsdInput / formatCeilingCents', () => {
    it('round-trips cents through the input representation', () => {
        expect(centsToUsdInput(1250)).toBe('12.50');
        expect(usdInputToCents(centsToUsdInput(1250))).toBe(1250);
        expect(centsToUsdInput(null)).toBe('');
        expect(centsToUsdInput(undefined)).toBe('');
    });

    it('formats a ceiling for display and answers null for none', () => {
        expect(formatCeilingCents(1250, 'en')).toBe('$12.50');
        expect(formatCeilingCents(1250, 'de')).toBe('12,50\u00a0$');
        expect(formatCeilingCents(5, 'en')).toBe('$0.05');
        expect(formatCeilingCents(null, 'en')).toBeNull();
    });
});

describe('readTypedCeiling', () => {
    it.each(['en', 'de', 'fr', 'ja'])(
        'keeps the meaning of every amount typed until now in %s',
        (locale) => {
            for (const value of [
                '12.50',
                '$25',
                ' 0.01 ',
                '0.125',
                '1234',
                '1234.567',
                '100000',
                '.5',
                '1e3',
            ]) {
                expect(readTypedCeiling(value, locale), value).toEqual({
                    kind: 'amount',
                    cents: usdInputToCents(value),
                });
            }
            expect(readTypedCeiling('   ', locale)).toEqual({ kind: 'amount', cents: null });
        },
    );

    it.each(['de', 'fr', 'pl', 'tr'])('asks what 1.234 and 1,234 mean in %s', (locale) => {
        const unclear = { kind: 'unclear', choices: [123_400, 123] };
        expect(readTypedCeiling('1.234', locale)).toEqual(unclear);
        expect(readTypedCeiling('1,234', locale)).toEqual(unclear);
        expect(readTypedCeiling('1.234\u00a0$', locale)).toEqual(unclear);
    });

    it('does not ask where the point is the decimal sign', () => {
        expect(readTypedCeiling('1.234', 'en')).toEqual({ kind: 'amount', cents: 123 });
        expect(readTypedCeiling('1,234', 'en')).toEqual({ kind: 'amount', cents: 123_400 });
        expect(readTypedCeiling('$1,234', 'ja')).toEqual({ kind: 'amount', cents: 123_400 });
    });

    it.each(['en', 'de', 'fr'])('takes an amount the way a page writes it in %s', (locale) => {
        for (const value of [
            '1.234,50',
            '1,234.50',
            '1 234,50',
            '1\u202f234,50\u00a0$',
            '$1,234.5',
        ]) {
            expect(readTypedCeiling(value, locale), value).toEqual({
                kind: 'amount',
                cents: 123_450,
            });
        }
        expect(readTypedCeiling('12,50', locale)).toEqual({ kind: 'amount', cents: 1250 });
        expect(readTypedCeiling('12.50 $', locale)).toEqual({ kind: 'amount', cents: 1250 });
    });

    it.each([
        'abc',
        '$',
        '0',
        '-5',
        '1,2,3',
        '1.234.50',
        '0,125',
        '12,345.6789',
        '200.000',
        '100.000,01',
    ])('refuses %s instead of guessing', (value) => {
        expect(readTypedCeiling(value, 'de')).toEqual({ kind: 'invalid' });
    });
});
