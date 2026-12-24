import { describe, expect, it } from 'vitest';
import { localeNames, textsOf } from './locale-messages';

/**
 * A dialog that asks for a yes or a no needs two buttons a reader can tell apart. In some languages
 * the word for "Revoke" was the word for "Cancel" too, so both buttons of the dialog said the same.
 */

const ENGLISH = new Map(textsOf('en'));

/** Every place in the language files that has the two buttons of one dialog. */
const DIALOGS = [...ENGLISH.keys()]
    .filter((key) => key.endsWith('.confirm'))
    .map((key) => key.slice(0, -'.confirm'.length))
    .filter((dialog) => ENGLISH.has(`${dialog}.cancel`));

describe('the two buttons of a dialog', () => {
    it('are found in the language files', () => {
        expect(DIALOGS).toContain('dashboard.settings.apiKeys.revoke');
        expect(DIALOGS).toContain('dashboard.settings.apiKeys.integration.revoke');
    });

    it.each(localeNames())('do not say the same in %s', (locale) => {
        const texts = new Map([...ENGLISH, ...textsOf(locale)]);
        const button = (key: string) => texts.get(key)?.toLocaleLowerCase(locale);

        const alike = DIALOGS.filter((dialog) => {
            return button(`${dialog}.confirm`) === button(`${dialog}.cancel`);
        });

        expect(alike).toEqual([]);
    });

    it.each(['dashboard.settings.apiKeys.revoke', 'dashboard.settings.apiKeys.integration.revoke'])(
        'differ by more than the helper verb in Turkish: %s',
        (dialog) => {
            const texts = new Map(textsOf('tr'));
            const cancel = texts.get(`${dialog}.cancel`);
            const confirm = texts.get(`${dialog}.confirm`);

            expect(confirm?.toLocaleLowerCase('tr')).not.toBe(
                `${cancel} et`.toLocaleLowerCase('tr'),
            );
        },
    );
});
