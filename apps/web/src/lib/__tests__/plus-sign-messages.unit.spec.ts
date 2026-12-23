import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

type Tree = { [key: string]: string | Tree };

const STARTS_WITH_PLUS = /^\s*[+＋]/;

/** Paths of the texts in `own` that start with a plus sign the English text does not have. */
function addedPlusSigns(own: Tree, english: Tree, prefix = ''): string[] {
    return Object.entries(own).flatMap(([key, value]) => {
        const path = `${prefix}${key}`;
        const source = english[key];
        if (source === undefined) {
            return [];
        }
        if (typeof value !== 'string') {
            return addedPlusSigns(value, source as Tree, `${path}.`);
        }
        const isAdded = STARTS_WITH_PLUS.test(value) && !STARTS_WITH_PLUS.test(source as string);
        if (isAdded) {
            return [path];
        }
        return [];
    });
}

const ENGLISH = readLocaleBundle('en') as Tree;
const TRANSLATED_LOCALES = localeNames().filter((locale) => locale !== 'en');

describe('the plus sign in front of a label', () => {
    // The button draws its own plus icon, so a plus in the text shows two of them.
    it.each(TRANSLATED_LOCALES)('is only in the texts of %s that have it in English', (locale) => {
        const own = readLocaleBundle(locale) as Tree;

        expect(addedPlusSigns(own, ENGLISH)).toEqual([]);
    });
});
