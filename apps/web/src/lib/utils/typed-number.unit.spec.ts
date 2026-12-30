import { describe, expect, it } from 'vitest';
import { localeNames } from '@/lib/__tests__/locale-messages';
import {
    numberDraftText,
    readTypedNumber,
    readWholeNumber,
    readWrittenNumber,
    steppedNumber,
    withPossibleReading,
} from './typed-number';

const anyNumber = (plain: string) => {
    const value = Number(plain);
    return Number.isFinite(value) ? value : null;
};

describe('readWrittenNumber with more than two decimals', () => {
    it.each([
        ['1,234.567', 1234.567],
        ['1.234,567', 1234.567],
        ['1 234,5678', 1234.5678],
        ['1,00,000.125', 100_000.125],
    ])('reads %s in every language', (typed, value) => {
        for (const locale of localeNames()) {
            const written = readWrittenNumber(typed, locale, anyNumber, Infinity);
            expect(written, locale).toEqual({ kind: 'number', value });
        }
    });

    it.each([
        ['0,125', 0.125],
        [',5', 0.5],
        ['12,3456', 12.3456],
        ['1234,567', 1234.567],
    ])('reads %s where the comma is the decimal sign', (typed, value) => {
        expect(readWrittenNumber(typed, 'de', anyNumber, Infinity)).toEqual({
            kind: 'number',
            value,
        });
        expect(readWrittenNumber(typed, 'en', anyNumber, Infinity)).toEqual({ kind: 'invalid' });
    });

    it('keeps reading three groups as one number', () => {
        const million = { kind: 'number', value: 1_234_567 };
        expect(readWrittenNumber('1,234,567', 'en', anyNumber, Infinity)).toEqual(million);
        expect(readWrittenNumber('1.234.567', 'de', anyNumber, Infinity)).toEqual(million);
    });
});

describe('readTypedNumber', () => {
    it.each([
        ['1000', 1000],
        ['0', 0],
        ['-3', -3],
        ['+5', 5],
        ['0.125', 0.125],
        ['1e3', 1000],
        ['1234.5678', 1234.5678],
        ['25 %', 25],
        ['$1,000.50', 1000.5],
        ['1,234.567', 1234.567],
    ])('keeps the meaning of %s, which a number field read too', (typed, value) => {
        for (const locale of localeNames()) {
            expect(readTypedNumber(typed, locale), locale).toEqual({ kind: 'number', value });
        }
    });

    it.each([
        ['12,5', 12.5],
        ['-12,5', -12.5],
        ['\u22125', -5],
        ['1.234,50 \u20ac', 1234.5],
        ['\uff11\uff12', 12],
        ['\u0661\u0662\u066b\u0665', 12.5],
    ])('reads %s, which a number field changed or refused', (typed, value) => {
        for (const locale of localeNames()) {
            expect(readTypedNumber(typed, locale), locale).toEqual({ kind: 'number', value });
        }
    });

    it('asks what 1.234 means in a language with a decimal comma', () => {
        const unclear = { kind: 'unclear', choices: [1234, 1.234] };
        expect(readTypedNumber('1.234', 'de')).toEqual(unclear);
        expect(readTypedNumber('1,234', 'de')).toEqual(unclear);
        expect(readTypedNumber('-1.234', 'de')).toEqual({
            kind: 'unclear',
            choices: [-1234, -1.234],
        });
    });

    it('keeps both meanings apart in English', () => {
        expect(readTypedNumber('1.234', 'en')).toEqual({ kind: 'number', value: 1.234 });
        expect(readTypedNumber('1,234', 'en')).toEqual({ kind: 'number', value: 1234 });
    });

    it.each(['abc', '12k', '--5', '5-', '0x10', 'Infinity', '1.2.3', '%', '1e999'])(
        'refuses %s',
        (typed) => {
            expect(readTypedNumber(typed, 'de')).toEqual({ kind: 'invalid' });
        },
    );

    it.each([
        ['1000 users', 'users', 1000],
        ['1000 Users', ' users ', 1000],
        ['12.50 usd', 'usd', 12.5],
        ['US$1000', 'usd', 1000],
        ['-5 pts', 'pts', -5],
    ])('takes %s next to the unit "%s"', (typed, unit, value) => {
        for (const locale of localeNames()) {
            const read = readTypedNumber(typed, locale, unit);
            expect(read, locale).toEqual({ kind: 'number', value });
        }
    });

    it.each([
        ['4.5', '5', 4.5],
        ['50', '0', 50],
        ['12', '2', 12],
        ['99.1', '1', 99.1],
        ['11', '1', 11],
        ['-5', '-', -5],
        ['5000', '000', 5000],
        ['12 m2', 'm2', 12],
        ['25 \u00b0', '\u00b0', 25],
    ])('keeps every sign of %s next to the unit "%s"', (typed, unit, value) => {
        for (const locale of localeNames()) {
            const read = readTypedNumber(typed, locale, unit);
            expect(read, locale).toEqual({ kind: 'number', value });
        }
    });

    it.each([
        ['12 months', 'users'],
        ['users', 'users'],
        ['12k', 'k users'],
        ['$', 'usd'],
        ['12 1', '1'],
        ['5 -', '-'],
    ])('refuses %s next to the unit "%s"', (typed, unit) => {
        expect(readTypedNumber(typed, 'en', unit)).toEqual({ kind: 'invalid' });
    });

    it('knows an empty field', () => {
        expect(readTypedNumber('  ', 'de')).toEqual({ kind: 'empty' });
    });
});

describe('numberDraftText', () => {
    it('is read back as the same number in every language', () => {
        for (const locale of localeNames()) {
            for (const value of [
                0, 1000, -3, 12.5, -0.1, 0.0625, 1.234, -999.125, 1234.5678, 12_345_678,
            ]) {
                const text = numberDraftText(value, locale);
                expect(readTypedNumber(text, locale), text).toEqual({ kind: 'number', value });
            }
        }
    });

    it('writes a number without decimals the way it was typed', () => {
        for (const locale of localeNames()) {
            expect(numberDraftText(1000, locale)).toBe('1000');
            expect(numberDraftText(-3, locale)).toBe('-3');
        }
    });
});

describe('steppedNumber', () => {
    it('counts the way a number field does', () => {
        expect(steppedNumber({ kind: 'empty' }, 1)).toBe(1);
        expect(steppedNumber({ kind: 'empty' }, -1)).toBe(-1);
        expect(steppedNumber({ kind: 'number', value: 12.5 }, 1)).toBe(13.5);
        expect(steppedNumber({ kind: 'number', value: 1.005 }, -1)).toBe(0.005);
        expect(steppedNumber({ kind: 'number', value: 1 }, -1, 1)).toBe(1);
    });

    it('does not guess where the number is not clear', () => {
        expect(steppedNumber({ kind: 'invalid' }, 1)).toBeNull();
        expect(steppedNumber({ kind: 'unclear', choices: [1234, 1.234] }, 1)).toBeNull();
    });
});

describe('readWholeNumber', () => {
    it.each([
        ['1000', 1000],
        ['1.000', 1000],
        ['1,000', 1000],
        ['1 000', 1000],
        ['1.234', 1234],
        ['-1.234', -1234],
        ['20.000 users', 20_000],
        ['1.234.567', 1_234_567],
        ['1,00,000', 100_000],
        ['0', 0],
    ])('reads %s the same in every language', (typed, value) => {
        for (const locale of localeNames()) {
            const whole = readWholeNumber(typed, locale, 'users');
            expect(whole, locale).toEqual({ kind: 'number', value });
        }
    });

    it.each(['1,5', '1.5', '0,125', '1.234,50', 'abc', '-'])('takes no %s', (typed) => {
        for (const locale of localeNames()) {
            expect(readWholeNumber(typed, locale), locale).toEqual({ kind: 'invalid' });
        }
    });

    it('knows an empty field', () => {
        expect(readWholeNumber(' ', 'de')).toEqual({ kind: 'empty' });
    });
});

describe('withPossibleReading', () => {
    const unclear = readTypedNumber('1.234', 'de');
    const upTo = (max: number) => (value: number) => value <= max;

    it.each([
        ['both readings', upTo(5000), { kind: 'unclear', choices: [1234, 1.234] }],
        ['the smaller one', upTo(100), { kind: 'unclear', choices: [1234, 1.234] }],
        ['whole numbers', Number.isInteger, { kind: 'number', value: 1234 }],
        ['neither', upTo(1), { kind: 'number', value: 1234 }],
    ])('reads 1.234 where a field can take %s', (_, isPossible, expected) => {
        expect(withPossibleReading(unclear, isPossible)).toEqual(expected);
    });

    it('leaves a clear number alone, also outside the limits', () => {
        const clear = readTypedNumber('12,5', 'de');
        expect(withPossibleReading(clear, upTo(1))).toEqual({ kind: 'number', value: 12.5 });
    });
});
