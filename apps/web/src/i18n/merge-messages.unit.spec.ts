import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from '../lib/__tests__/locale-messages';
import { mergeMessages } from './merge-messages';

const DELETE_CONSEQUENCES = 'dashboard.dangerZone.delete.confirmItems';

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

    it.each(localeNames())('lists what an account deletion removes in %s', (locale) => {
        const own = listAt(readLocaleBundle(locale), DELETE_CONSEQUENCES);
        const translate = createTranslator({
            locale,
            messages: localeMessages(locale),
        }) as unknown as (key: string) => string;

        const shown = own.map((_, index) => translate(`${DELETE_CONSEQUENCES}.${index}`));

        expect(shown).toEqual(own);
    });
});
