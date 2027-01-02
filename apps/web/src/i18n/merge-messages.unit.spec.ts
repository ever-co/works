import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from '../lib/__tests__/locale-messages';
import { mergeMessages } from './merge-messages';

/** What an account deletion removes, and what happens after asking for one. */
const TRANSLATED_LISTS = [
    'dashboard.dangerZone.delete.confirmItems',
    'auth.deleteAccount.request.whatHappens',
];

function listAt(messages: unknown, path: string): string[] {
    let node = messages as Record<string, unknown>;
    for (const key of path.split('.')) {
        node = node[key] as Record<string, unknown>;
    }
    return node as unknown as string[];
}

describe('mergeMessages', () => {
    it('puts the translated items in place of the English ones', () => {
        const merged = mergeMessages(
            { steps: ['Open', 'Confirm'] },
            { steps: ['Öffnen', 'Bestätigen'] },
        );

        expect(merged).toEqual({ steps: ['Öffnen', 'Bestätigen'] });
    });

    it('keeps the English item where the locale has none', () => {
        const merged = mergeMessages({ steps: ['Open', 'Confirm'] }, { steps: ['Öffnen'] });

        expect(merged).toEqual({ steps: ['Öffnen', 'Confirm'] });
    });

    it('keeps the English text for a missing key or a missing list', () => {
        const english = { title: 'Delete', nested: { hint: 'Hint', steps: ['Open'] } };
        const own = { title: 'Löschen' };

        expect(mergeMessages(english, own)).toEqual({ ...english, title: 'Löschen' });
    });

    describe.each(TRANSLATED_LISTS)('%s', (path) => {
        const english = listAt(readLocaleBundle('en'), path);

        it.each(localeNames())('shows the items of %s, each once and in its order', (locale) => {
            const own = listAt(readLocaleBundle(locale), path);
            const translate = createTranslator({
                locale,
                messages: localeMessages(locale),
            }) as unknown as (key: string) => string;
            const merged = listAt(localeMessages(locale), path);
            const shown = merged.map((_, index) => translate(`${path}.${index}`));

            expect(shown).toEqual(own);
            expect(shown).toHaveLength(english.length);
        });
    });
});
