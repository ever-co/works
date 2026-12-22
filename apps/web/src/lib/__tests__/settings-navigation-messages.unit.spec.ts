import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames } from './locale-messages';

type Translate = (key: string) => string;

describe('settings navigation', () => {
    it.each(localeNames())('names the GitHub App page after GitHub in %s', (locale) => {
        const translator = createTranslator({ locale, messages: localeMessages(locale) });
        const translate = translator as unknown as Translate;

        expect(translate('dashboard.settings.tabs.githubApp')).toContain('GitHub');
    });
});
