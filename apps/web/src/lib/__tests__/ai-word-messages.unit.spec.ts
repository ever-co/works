import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

const ENGLISH_ABBREVIATION = /(?<![A-Za-z])AI(?![A-Za-z])/;

/** Words for AI that some languages used next to the one most of their texts use. */
const OTHER_WORDS: Record<string, RegExp> = {
    ar: ENGLISH_ABBREVIATION,
    de: ENGLISH_ABBREVIATION,
    es: ENGLISH_ABBREVIATION,
    fr: ENGLISH_ABBREVIATION,
    he: /בינה ה?מלאכותית/,
    hi: /एआई/,
    it: ENGLISH_ABBREVIATION,
    pl: /przez SI(?!\w)|sztuczn\w+ inteligencj/,
    pt: ENGLISH_ABBREVIATION,
    ru: ENGLISH_ABBREVIATION,
    tr: /(?<![A-Za-z])(AI|YZ)(?![A-Za-z])|[Yy]apay [Zz]eka/,
    uk: ENGLISH_ABBREVIATION,
};

/** Products are called the same in every language. */
const PRODUCT_NAMES = /\b(Ever|SIM|Sim|Vertex) AI\b|\bAI Studio\b|\bAwesome AI Tools\b/g;

/** The texts of the app launcher change on their own; no page shows the subtitle of Discover. */
const LEFT_OUT = /^dashboard\.(appLauncher\.|discover\.subtitle$)/;

describe('the word for AI', () => {
    it.each(Object.entries(OTHER_WORDS))('is the same in every text in %s', (locale, others) => {
        const texts = textsOf(locale)
            .filter(([path]) => !LEFT_OUT.test(path))
            .filter(([, text]) => others.test(text.replace(PRODUCT_NAMES, '')));

        expect(texts).toEqual([]);
    });
});
