import { describe, expect, it } from 'vitest';
import type { AbstractIntlMessages } from 'next-intl';
import { localeNames, readLocaleBundle } from './locale-messages';

/** The scripts a language is written in. Latin comes on top everywhere, for names and code. */
const SCRIPTS: Record<string, readonly string[]> = {
    ar: ['Arabic'],
    bg: ['Cyrillic'],
    he: ['Hebrew'],
    hi: ['Devanagari'],
    ja: ['Hiragana', 'Katakana', 'Han'],
    ko: ['Hangul'],
    ru: ['Cyrillic'],
    th: ['Thai'],
    uk: ['Cyrillic'],
    zh: ['Han'],
};

const LATIN_IN_CYRILLIC_WORD =
    /\p{Script=Cyrillic}\p{Script=Latin}|\p{Script=Latin}\p{Script=Cyrillic}/u;

function foreignLetters(locale: string, text: string): string[] {
    const known = ['Latin', 'Common', 'Inherited', ...(SCRIPTS[locale] ?? [])];
    const knownLetters = known.map((script) => `\\p{Script=${script}}`).join('');
    return text.match(new RegExp(`[^${knownLetters}]`, 'gu')) ?? [];
}

function textsOf(messages: AbstractIntlMessages, prefix = ''): [string, string][] {
    return Object.entries(messages).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value] as [string, string]];
        }
        return textsOf(value as AbstractIntlMessages, `${path}.`);
    });
}

describe('letters of another language inside a text', () => {
    it('are found', () => {
        expect(foreignLetters('th', '{count} ยอด查看')).toEqual(['查', '看']);
        expect(foreignLetters('nl', 'Theませlectie')).toEqual(['ま', 'せ']);
        expect(LATIN_IN_CYRILLIC_WORD.test('Зaдача')).toBe(true);
    });

    it('are not product names, signs or accents', () => {
        expect(foreignLetters('ru', 'Work «Каталог» на Vercel, 3 ч…')).toEqual([]);
        expect(foreignLetters('vi', 'Triển khai ⚠️')).toEqual([]);
        expect(LATIN_IN_CYRILLIC_WORD.test('Work-ов')).toBe(false);
    });

    it.each(localeNames())('do not stand in %s', (locale) => {
        const texts = textsOf(readLocaleBundle(locale));
        const foreign = texts
            .filter(([, text]) => foreignLetters(locale, text).length > 0)
            .map(([path, text]) => `${path}: ${text}`);
        const mixedWords = texts
            .filter(([, text]) => LATIN_IN_CYRILLIC_WORD.test(text))
            .map(([path, text]) => `${path}: ${text}`);

        expect(texts.length).toBeGreaterThan(0);
        expect(foreign).toEqual([]);
        expect(mixedWords).toEqual([]);
    });
});
