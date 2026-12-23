import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { sizeText } from './size-text';

describe('sizeText', () => {
    it.each([
        ['en', '1.5 GB'],
        ['de', '1,5 GB'],
        ['ja', '1.5 GB'],
        ['fr', '1,5 Go'],
        ['ru', '1,5 ГБ'],
        ['uk', '1,5 ГБ'],
    ])('writes the number and the unit the way %s does', (locale, expected) => {
        expect(sizeText(1.5, 'GB', locale)).toBe(expected);
    });

    it('keeps the decimals that are asked for', () => {
        expect(sizeText(2, 'MB', 'en', 1)).toBe('2.0 MB');
        expect(sizeText(2, 'MB', 'en')).toBe('2 MB');
        expect(sizeText(1.45, 'MB', 'en', 1)).toBe(`${(1.45).toFixed(1)} MB`);
    });

    it('never groups the digits, so 1023 is not read as a decimal', () => {
        expect(sizeText(1023, 'KB', 'de')).toBe('1023 KB');
    });

    it('tells the units of 1024 apart in Russian and Ukrainian', () => {
        expect(sizeText(1, 'MiB', 'ru')).toBe('1 МиБ');
        expect(sizeText(1, 'MiB', 'uk')).toBe('1 МіБ');
    });
});

describe('a size per second', () => {
    it.each([
        ['en', '3.4 KB/s'],
        ['fr', '3,4 Ko/s'],
        ['ru', '3,4 КБ/с'],
        ['uk', '3,4 КБ/с'],
    ])('stays in one script in %s', (locale, expected) => {
        const t = createTranslator({
            locale,
            messages: localeMessages(locale),
            namespace: 'fleet.sessions.detail',
        });
        expect(t('bandwidth', { rate: sizeText(3.4, 'KB', locale, 1) })).toBe(expected);
    });
});
