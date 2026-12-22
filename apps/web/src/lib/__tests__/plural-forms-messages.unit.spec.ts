import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';
import { missingPluralForms } from './plural-forms';

type Tree = { [key: string]: string | Tree };

function texts(node: Tree, prefix = ''): Array<[string, string]> {
    return Object.entries(node).flatMap(([key, value]): Array<[string, string]> => {
        const path = `${prefix}${key}`;
        if (typeof value === 'string') {
            return [[path, value]];
        }
        return texts(value, `${path}.`);
    });
}

/** Without its own form a count falls back to "other", so Russian writes "2 ошибок" for "2 ошибки". */
describe('plural forms', () => {
    it.each(localeNames())('are all written in %s', (locale) => {
        const incomplete: string[] = [];
        for (const [path, message] of texts(readLocaleBundle(locale) as Tree)) {
            const missing = missingPluralForms(message, locale);
            if (missing.length > 0) {
                incomplete.push(`${path} lacks ${missing.join(', ')}`);
            }
        }

        expect(incomplete).toEqual([]);
    });

    it.each([
        ['ru', '{count, plural, one {# файл} other {# файлов}}', ['many', 'few']],
        ['pl', '{count, plural, one {# plik} few {# pliki} many {# plików}}', ['other']],
        // French counts zero as "one", so only the first text lacks a form.
        ['fr', '{count, plural, =1 {1 fichier} other {# fichiers}}', ['one']],
        ['fr', '{count, plural, =0 {Aucun} =1 {1 fichier} other {# fichiers}}', []],
        ['en', '{count, plural, =0 {No files} =1 {1 file} other {# files}}', []],
        ['ja', '{count, plural, other {# 件}}', []],
    ])('finds the forms a %s text lacks', (locale, message, expected) => {
        expect(missingPluralForms(message, locale)).toEqual(expected);
    });
});
