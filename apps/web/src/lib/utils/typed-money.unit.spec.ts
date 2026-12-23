import { describe, expect, it } from 'vitest';
import { usdInputToCents } from '@/components/settings/fleet-cost-ceiling.shared';
import { readTypedMoney } from './typed-money';

describe('readTypedMoney', () => {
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
                expect(readTypedMoney(value, locale, usdInputToCents), value).toEqual({
                    kind: 'amount',
                    cents: usdInputToCents(value),
                });
            }
            expect(readTypedMoney('   ', locale, usdInputToCents)).toEqual({ kind: 'empty' });
        },
    );

    it.each(['de', 'fr', 'pl', 'tr'])('asks what 1.234 and 1,234 mean in %s', (locale) => {
        const unclear = { kind: 'unclear', choices: [123_400, 123] };
        expect(readTypedMoney('1.234', locale, usdInputToCents)).toEqual(unclear);
        expect(readTypedMoney('1,234', locale, usdInputToCents)).toEqual(unclear);
        expect(readTypedMoney('1.234\u00a0$', locale, usdInputToCents)).toEqual(unclear);
    });

    it('does not ask where the point is the decimal sign', () => {
        expect(readTypedMoney('1.234', 'en', usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 123,
        });
        expect(readTypedMoney('1,234', 'en', usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 123_400,
        });
        expect(readTypedMoney('$1,234', 'ja', usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 123_400,
        });
    });

    it.each(['en', 'de', 'fr'])('takes an amount the way a page writes it in %s', (locale) => {
        for (const value of [
            '1.234,50',
            '1,234.50',
            '1 234,50',
            '1\u202f234,50\u00a0$',
            '$1,234.5',
        ]) {
            expect(readTypedMoney(value, locale, usdInputToCents), value).toEqual({
                kind: 'amount',
                cents: 123_450,
            });
        }
        expect(readTypedMoney('12,50', locale, usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 1250,
        });
        expect(readTypedMoney('12.50 $', locale, usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 1250,
        });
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
        expect(readTypedMoney(value, 'de', usdInputToCents)).toEqual({ kind: 'invalid' });
    });
});
