import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages } from './locale-messages';

interface RawTexts {
    raw: (key: string) => string;
}

interface SharedWord {
    /** The text, from the root of the bundle. */
    key: string;
    /** For each locale checked, the word the text must use. */
    words: Readonly<Record<string, string>>;
}

/**
 * A text that names something the app shows elsewhere (a page of the menu, a section, a field, a
 * filter) uses the word shown there, so people recognise what it points to.
 */
const SHARED_WORDS: readonly SharedWord[] = [
    // The menu calls the page Goals.
    { key: 'dashboard.settings.everGauzy.subtitle', words: { ja: 'ゴール', pt: 'objetivos' } },
    { key: 'dashboard.settings.digest.subtitle', words: { id: 'sasaran' } },
    // The agent turns a build request into a plan that waits for approval; it no longer runs it.
    {
        key: 'dashboard.settings.workAgent.sections.queue.description',
        words: { ar: 'خطة', bg: 'план', de: 'Plan', es: 'plan', fr: 'plan', he: 'תוכנית' },
    },
    // The plan stays inside the limits of the Guardrails section.
    {
        key: 'dashboard.settings.workAgent.sections.queue.description',
        words: {
            ar: 'حواجز السلامة',
            bg: 'ограничения',
            de: 'Guardrails',
            es: 'limitaciones',
            fr: 'barrières de sécurité',
            he: 'מגבלות',
        },
    },
];

const CASES = SHARED_WORDS.flatMap(({ key, words }) =>
    Object.entries(words).map(([locale, word]) => ({ key, locale, word })),
);

function rawText(locale: string, key: string): string {
    const translator = createTranslator({ locale, messages: localeMessages(locale) });
    const texts = translator as unknown as RawTexts;
    return texts.raw(key);
}

describe('shared words', () => {
    it.each(CASES)('$key uses "$word" in $locale', ({ key, locale, word }) => {
        const text = rawText(locale, key).toLowerCase();

        expect(text).toContain(word.toLowerCase());
    });
});
