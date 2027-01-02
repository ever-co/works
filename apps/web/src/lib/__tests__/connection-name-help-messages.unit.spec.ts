import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from './locale-messages';

type Translate = (key: string) => string;

const NAME_HELP = 'dashboard.settings.connections.form.nameHelp';

/**
 * The connection form's name help shows the tool prefix `mcp__<name>__<tool>`. Written bare, the
 * message parser reads `<name>` and `<tool>` as tags that never close, so the form showed the
 * message key instead of the help in every locale.
 */
describe('connection name help', () => {
    it.each(localeNames())('shows the tool prefix in %s', (locale) => {
        const errors: string[] = [];
        const translator = createTranslator({
            locale,
            messages: localeMessages(locale),
            onError: (error) => errors.push(error.message),
        });
        const translate = translator as unknown as Translate;

        const text = translate(NAME_HELP);

        expect(errors).toEqual([]);
        expect(text).toContain('mcp__<name>__<tool>');
    });
});
