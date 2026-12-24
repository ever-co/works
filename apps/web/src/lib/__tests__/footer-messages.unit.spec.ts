import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeNames, rawText } from './locale-messages';

/** The line at the bottom of every page. */
describeAreaStrings({
    name: 'Footer',
    root: 'common.footer',
    sameInEveryLocale: ['api'],
    sameAsEnglishIn: {
        build: ['de', 'fr', 'id', 'it', 'nl'],
        web: ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
    },
    leafCount: 6,
});

describe('the version in the footer', () => {
    it.each(localeNames())('is named in %s as on the About page', (locale) => {
        const aboutPage = rawText(locale, 'dashboard.about.environment.build');
        expect(rawText(locale, 'common.footer.build')).toBe(aboutPage);
    });
});
