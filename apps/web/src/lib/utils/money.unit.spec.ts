import { describe, expect, it } from 'vitest';
import { formatMoney, formatMoneyCents, WHOLE_AMOUNT } from './money';

/** Languages put a no-break space between the number and the sign. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('formatMoneyCents', () => {
    it('writes the amount the way the language does', () => {
        expect(formatMoneyCents(123_450, 'usd', 'en')).toBe('$1,234.50');
        expect(plain(formatMoneyCents(123_450, 'usd', 'de'))).toBe('1.234,50 $');
        expect(plain(formatMoneyCents(123_450, 'usd', 'fr'))).toBe('1 234,50 $');
        expect(plain(formatMoneyCents(1_250, 'usd', 'pl'))).toBe('12,50 $');
    });

    it('never changes the currency', () => {
        expect(plain(formatMoneyCents(1_250, 'eur', 'en'))).toBe('€12.50');
        expect(plain(formatMoneyCents(1_250, 'eur', 'de'))).toBe('12,50 €');
        expect(plain(formatMoneyCents(1_250, 'cad', 'fr'))).toBe('12,50 $CA');
        expect(formatMoneyCents(1_250, 'cad', 'en')).toBe('CA$12.50');
    });

    it('keeps the decimals a place asks for', () => {
        expect(formatMoneyCents(2_900, 'usd', 'en', WHOLE_AMOUNT)).toBe('$29');
        expect(plain(formatMoneyCents(2_900, 'usd', 'de', WHOLE_AMOUNT))).toBe('29 $');
        expect(formatMoney(0.0123, 'usd', 'en', { maximumFractionDigits: 4 })).toBe('$0.0123');
    });

    it('still names the amount when the currency code is not one', () => {
        expect(formatMoneyCents(1_250, 'credits', 'de')).toBe('12.50 CREDITS');
    });
});
