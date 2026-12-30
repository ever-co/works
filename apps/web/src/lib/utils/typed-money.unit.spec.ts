import { describe, expect, it } from 'vitest';
import { localeNames } from '@/lib/__tests__/locale-messages';
import { usdInputToCents } from '@/components/settings/fleet-cost-ceiling.shared';
import { formatMoney } from './money';
import {
    moneyDraftText,
    readTypedMoney,
    steppedCents,
    type TypedMoney,
    shortMoneyText,
} from './typed-money';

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

    it('takes cents without a zero where the comma is the decimal sign', () => {
        for (const value of [',5', ',50']) {
            expect(readTypedMoney(value, 'de', usdInputToCents)).toEqual({
                kind: 'amount',
                cents: 50,
            });
            expect(readTypedMoney(value, 'en', usdInputToCents)).toEqual({ kind: 'invalid' });
        }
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

describe('readTypedMoney with the digits of other keyboards', () => {
    it.each([
        ['full-width digits', '\uff11\uff12\uff0e\uff15\uff10'],
        ['full-width digits with a comma', '\uff11\uff12\uff0c\uff15\uff10'],
        ['Arabic digits', '\u0661\u0662\u066b\u0665\u0660'],
    ])('reads %s', (_name, value) => {
        expect(readTypedMoney(value, 'ja', usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 1250,
        });
    });

    it('reads the thousands sign between Arabic digits', () => {
        const value = '\u0661\u066c\u0662\u0663\u0664';
        expect(readTypedMoney(value, 'ar', usdInputToCents)).toEqual({
            kind: 'amount',
            cents: 123_400,
        });
    });
});

describe('readTypedMoney with other ways to write an amount', () => {
    const anyAmount = (plain: string) => {
        const amount = Number(plain);
        if (!Number.isFinite(amount)) return null;
        return Math.round(amount * 100);
    };

    it.each([
        ['1,00,000', 10_000_000],
        ['12,34,567.50', 123_456_750],
        ["1'234.50", 123_450],
        ['1\u2019234,50', 123_450],
        ['5,', 500],
        ['5.', 500],
    ])('reads %s the same in every language', (value, cents) => {
        for (const locale of localeNames()) {
            expect(readTypedMoney(value, locale, anyAmount), locale).toEqual({
                kind: 'amount',
                cents,
            });
        }
    });

    it.each(['1,00,00', '1,000,00,000', '1,00,000,5'])('refuses %s', (value) => {
        expect(readTypedMoney(value, 'hi', anyAmount)).toEqual({ kind: 'invalid' });
    });
});

describe('readTypedMoney with an amount copied from the page', () => {
    it.each(['usd', 'eur', 'cad', 'pln'])('reads it back in every language in %s', (currency) => {
        for (const locale of localeNames()) {
            const copied = formatMoney(12.5, currency, locale);
            expect(readTypedMoney(copied, locale, usdInputToCents, currency), copied).toEqual({
                kind: 'amount',
                cents: 1250,
            });
        }
    });

    it.each(['12.50 usd', '$12.50 USD', 'USD $12.50', 'US$12.50', 'us$ 12.50', '12.50 US$'])(
        'reads %s in a dollar budget in every language',
        (typed) => {
            for (const locale of localeNames()) {
                expect(readTypedMoney(typed, locale, usdInputToCents), locale).toEqual({
                    kind: 'amount',
                    cents: 1250,
                });
            }
        },
    );

    it.each(['usd', 'eur'])('never makes an amount of a sign alone in %s', (currency) => {
        // `Number('')` is 0, which some fields take.
        const takesZero = (plain: string) => {
            const amount = Number(plain);
            if (!Number.isFinite(amount)) return null;
            return Math.round(amount * 100);
        };
        for (const locale of localeNames()) {
            for (const typed of ['$', '€', 'usd', 'EUR', '$ USD', '.', ',', '-', '\u200e']) {
                const read = readTypedMoney(typed, locale, takesZero, currency);
                expect(read, `${typed} in ${locale}`).toEqual({ kind: 'invalid' });
            }
            expect(readTypedMoney(' ', locale, takesZero, currency)).toEqual({ kind: 'empty' });
        }
    });

    it.each(['€12.50', '12,50 EUR', '$12.50 €'])('refuses %s in a dollar budget', (typed) => {
        expect(readTypedMoney(typed, 'de', usdInputToCents)).toEqual({ kind: 'invalid' });
    });

    it('refuses the sign of another currency', () => {
        expect(readTypedMoney('12,50 €', 'de', usdInputToCents, 'usd')).toEqual({
            kind: 'invalid',
        });
    });

    it('takes an unknown currency by its code', () => {
        expect(readTypedMoney('12,50 CREDITS', 'de', usdInputToCents, 'credits')).toEqual({
            kind: 'amount',
            cents: 1250,
        });
    });
});

describe('moneyDraftText', () => {
    it('shows an amount with two decimals and the decimal sign of the page', () => {
        expect(moneyDraftText(5000, 'en')).toBe('50.00');
        expect(moneyDraftText(1, 'en')).toBe('0.01');
        expect(moneyDraftText(0, 'en')).toBe('0.00');
        expect(moneyDraftText(5000, 'de')).toBe('50,00');
        expect(moneyDraftText(5000, 'ar')).toBe('50.00');
    });

    it('can leave out the decimals of a whole amount', () => {
        expect(moneyDraftText(5000, 'de', 0)).toBe('50');
        expect(moneyDraftText(1250, 'de', 0)).toBe('12,5');
    });

    it.each(localeNames())('is read back as the same amount in %s', (locale) => {
        for (const cents of [1, 1250, 123_400, 123_450, 9_999_999]) {
            for (const minimumDecimals of [0, 2]) {
                const text = moneyDraftText(cents, locale, minimumDecimals);
                expect(readTypedMoney(text, locale, usdInputToCents), text).toEqual({
                    kind: 'amount',
                    cents,
                });
            }
        }
    });
});

describe('steppedCents', () => {
    const amount = (cents: number): TypedMoney => ({ kind: 'amount', cents });

    it('goes one cent up or down', () => {
        expect(steppedCents(amount(1250), 1, 1)).toBe(1251);
        expect(steppedCents(amount(1250), -1, 1)).toBe(1249);
    });

    it('starts an empty field at zero', () => {
        expect(steppedCents({ kind: 'empty' }, 1, 1)).toBe(1);
        expect(steppedCents({ kind: 'empty' }, -1, 0)).toBe(0);
        expect(steppedCents({ kind: 'empty' }, -1, 1)).toBeNull();
    });

    it('stops at the smallest amount', () => {
        expect(steppedCents(amount(1), -1, 1)).toBe(1);
        expect(steppedCents(amount(0), -1, 0)).toBe(0);
    });

    it('leaves an amount alone that it cannot read', () => {
        expect(steppedCents({ kind: 'invalid' }, 1, 1)).toBeNull();
        expect(steppedCents({ kind: 'unclear', choices: [123_400, 123] }, 1, 1)).toBeNull();
    });
});

describe('shortMoneyText', () => {
    it.each([
        [2500, 'de', '25'],
        [1250, 'de', '12,50'],
        [1250, 'en', '12.50'],
        [123400, 'de', '1234'],
        [0, 'en', '0'],
    ])('writes %i cents on a %s page as %s', (cents, locale, text) => {
        expect(shortMoneyText(cents, locale)).toBe(text);
    });
});
