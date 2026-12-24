import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

const ENGLISH_ABBREVIATION = /(?<![A-Za-z])AI(?![A-Za-z])/;

/** The one word each of these languages uses for AI. */
const WORDS: Record<string, RegExp> = {
    ar: /ذكاء (ال)?اصطناعي/,
    de: /KI/,
    es: /IA/,
    fr: /IA/,
    he: ENGLISH_ABBREVIATION,
    hi: ENGLISH_ABBREVIATION,
    it: /IA/,
    pl: ENGLISH_ABBREVIATION,
    pt: /IA/,
    ru: /ИИ/,
    tr: /yapay zekâ/i,
    uk: /ШІ/,
};

/** Words for AI that some of them used next to it. */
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

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** No page shows these two. */
const NOT_SHOWN = new Set(['dashboard.discover.subtitle', 'metadata.title']);

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path) && !NOT_SHOWN.has(path))
        .map(([path, text]) => [path, text.replace(PRODUCT_NAMES, '')]);
}

describe('the word for AI', () => {
    const namesAi = new Set(
        textsToCheck('en')
            .filter(([, text]) => ENGLISH_ABBREVIATION.test(text))
            .map(([path]) => path),
    );

    it.each(Object.entries(WORDS))('is in every %s text that names it', (locale, word) => {
        const without = textsToCheck(locale)
            .filter(([path]) => namesAi.has(path))
            .filter(([, text]) => !word.test(text));

        expect(namesAi.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it.each(Object.entries(OTHER_WORDS))('is the same in every text in %s', (locale, others) => {
        const texts = textsToCheck(locale).filter(([, text]) => others.test(text));

        expect(texts).toEqual([]);
    });
});
