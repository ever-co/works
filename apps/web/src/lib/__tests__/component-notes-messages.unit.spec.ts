import { describe, expect, it } from 'vitest';
import { localeNames, rawText } from './locale-messages';

/** Notes of single components that used to be English in every language. */
const NOTES = [
    'dashboard.newPage.toasts.attachmentsNotLinked',
    'dashboard.templatesPage.notAvailable',
    'dashboard.workDetail.comparisons.notAWebAddress',
];
const TRANSLATED = localeNames().filter((locale) => locale !== 'en');

describe.each(NOTES)('%s', (key) => {
    it.each(TRANSLATED)('is translated in %s', (locale) => {
        expect(rawText(locale, key)).not.toBe(rawText('en', key));
    });
});
