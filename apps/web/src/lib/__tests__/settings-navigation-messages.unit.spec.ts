import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeMessages, localeNames } from './locale-messages';

type Translate = (key: string) => string;

describe('settings navigation', () => {
    it.each(localeNames())('names the GitHub App page after GitHub in %s', (locale) => {
        const translator = createTranslator({ locale, messages: localeMessages(locale) });
        const translate = translator as unknown as Translate;

        expect(translate('dashboard.settings.tabs.githubApp')).toContain('GitHub');
    });
});

/**
 * The settings navigation (`dashboard.settings.tabs`) named most pages in English in every
 * translated locale: Organization, Job runtime, Environments, Billing, Usage & Credits, Digest,
 * Notifications, Connections and Repositories among them.
 */
describeAreaStrings({
    name: 'Settings navigation',
    root: 'dashboard.settings.tabs',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['everGauzy', 'everPlatform', 'fleet'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        data: ['id'],
        githubApp: ['bg', 'es', 'fr', 'he', 'id', 'it', 'ja', 'nl', 'pt', 'ru', 'th', 'uk', 'zh'],
        notifications: ['fr'],
        repositories: ['de', 'nl'],
        webhooks: ['de', 'es', 'fr', 'he', 'nl', 'pt'],
        workAgent: ['nl', 'pl', 'ru', 'th', 'uk', 'vi'],
    },
    leafCount: 26,
});

/**
 * The section headings of the settings navigation (`dashboard.settings.groups`).
 */
describeAreaStrings({
    name: 'Settings sections',
    root: 'dashboard.settings.groups',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['product'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        account: ['it', 'nl'],
        plugins: ['de', 'fr', 'pt'],
    },
    leafCount: 5,
});
