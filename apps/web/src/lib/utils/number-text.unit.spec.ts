import { describe, expect, it } from 'vitest';
import { compactCount, fixedText } from './number-text';

describe('fixedText', () => {
    it.each([
        ['en', '0.90'],
        ['de', '0,90'],
        ['fr', '0,90'],
        ['ja', '0.90'],
    ])('keeps the decimals and writes the decimal sign of %s', (locale, expected) => {
        expect(fixedText(0.9, 2, locale)).toBe(expected);
    });

    it('never groups the digits', () => {
        expect(fixedText(1234.5, 1, 'de')).toBe('1234,5');
    });
});

describe('compactCount', () => {
    it.each([
        ['de', '3,1\u00a0Mio.'],
        ['fr', '3,1\u00a0M'],
        ['ja', '310万'],
    ])('shortens a large count the way %s does', (locale, expected) => {
        expect(compactCount(3_100_000, locale)).toBe(expected);
    });
});
