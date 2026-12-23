import { describe, expect, it } from 'vitest';
import { compactCount, fixedText, percentText } from './number-text';

describe('fixedText', () => {
    it.each([
        ['en', '0.90'],
        ['de', '0,90'],
        ['fr', '0,90'],
        ['ja', '0.90'],
    ])('keeps the decimals and writes the decimal sign of %s', (locale, expected) => {
        expect(fixedText(0.9, 2, locale)).toBe(expected);
    });

    it.each([
        ['en', '8.3'],
        ['de', '8,3'],
    ])('rounds the way the pages always did in %s', (locale, expected) => {
        expect(fixedText(8.35, 1, locale)).toBe(expected);
    });

    it('never groups the digits', () => {
        expect(fixedText(1234.5, 1, 'de')).toBe('1234,5');
    });
});

describe('percentText', () => {
    it.each([
        ['en', '97.0%', '31.2%', '40%'],
        ['de', '97,0\u00a0%', '31,2\u00a0%', '40\u00a0%'],
        ['tr', '%97,0', '%31,2', '%40'],
    ])('writes both signs the way %s does', (locale, fixed, short, whole) => {
        expect(percentText(97, locale, 1)).toBe(fixed);
        expect(percentText(31.2, locale)).toBe(short);
        expect(percentText(40, locale)).toBe(whole);
    });

    it('writes the same digits as before in English', () => {
        for (let hundredths = 0; hundredths <= 100_000; hundredths += 1) {
            const percent = hundredths / 100;
            expect(percentText(percent, 'en', 1)).toBe(`${percent.toFixed(1)}%`);
        }
    });

    it('never groups the digits of a process on many cores', () => {
        expect(percentText(1234.5, 'de', 1)).toBe('1234,5\u00a0%');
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

    it.each([
        ['de', 48_234, '48.234'],
        ['de', 1_234, '1234'],
        ['ja', 1_234, '1234'],
        ['fr', 48_234, '48,2\u00a0k'],
    ])('never rounds a count it does not shorten: %s %i', (locale, count, expected) => {
        expect(compactCount(count, locale)).toBe(expected);
    });
});
