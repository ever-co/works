import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * When an English text gets new words, its older words can stay behind in the other languages. They
 * differ from the English of today, so a comparison with English takes them for a translation. They
 * give themselves away because many languages share them, word for word.
 */
const LANGUAGES_THAT_NEVER_AGREE = 10;

/** Shorter texts are often names, such as a product or a file format. */
const FOUR_WORDS = /(?:[A-Za-z]{2,}[^A-Za-z{}]+){3}[A-Za-z]{2,}/;

function leaves(node: object, prefix = ''): [string, string][] {
    return Object.entries(node).flatMap(([key, value]): [string, string][] => {
        const path = `${prefix}${key}`;
        if (typeof value === 'object') {
            return leaves(value, `${path}.`);
        }
        return [[path, String(value)]];
    });
}

function largestGroup(texts: readonly string[]): number {
    const counts = new Map<string, number>();
    for (const text of texts) {
        counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    return Math.max(0, ...counts.values());
}

describe('texts whose English has changed', () => {
    it('do not keep their older English words in the other languages', () => {
        const english = leaves(readLocaleBundle('en'));
        const others = localeNames()
            .filter((locale) => locale !== 'en')
            .map((locale) => new Map(leaves(readLocaleBundle(locale))));

        const leftBehind = english.filter(([path, text]) => {
            const different = others
                .map((bundle) => bundle.get(path) ?? text)
                .filter((other) => other !== text)
                .filter((other) => FOUR_WORDS.test(other));
            return largestGroup(different) >= LANGUAGES_THAT_NEVER_AGREE;
        });

        expect(leftBehind.map(([path]) => path)).toEqual([]);
    });
});
