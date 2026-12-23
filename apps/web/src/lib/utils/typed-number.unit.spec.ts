import { describe, expect, it } from 'vitest';
import { localeNames } from '@/lib/__tests__/locale-messages';
import { readWrittenNumber } from './typed-number';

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
