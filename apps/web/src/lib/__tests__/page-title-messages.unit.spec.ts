import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import { describeAreaStrings } from './area-strings';
import { localeNames, rawText } from './locale-messages';

/**
 * Several browser tab titles (Billing, Catalog, Help, About and others) were in English on translated pages.
 */
describeAreaStrings({
    name: 'Page title',
    root: 'metadata',
    sameInEveryLocale: ['pages.generator'],
    sameAsEnglishIn: {
        'pages.dashboard': ['de', 'it', 'nl'],
        'pages.items': ['nl'],
        'pages.plugins': ['de', 'fr', 'pt'],
        'pages.catalogWorkflows': ['de', 'fr', 'nl'],
    },
    notRendered: ['pages.runs', 'pages.jobRuntime', 'pages.discover', 'pages.schedules'],
});

describe('the title of a Work page', () => {
    const titles = new Map(Object.entries(en.metadata.pages));
    const sharedNames = Object.entries(en.dashboard.workDetail.tabs)
        .filter(([name, tab]) => titles.get(name) === tab)
        .map(([name]) => name);

    it.each(localeNames())('is the name of its tab in %s', (locale) => {
        expect(sharedNames).toContain('deploy');
        for (const name of sharedNames) {
            const tab = rawText(locale, `dashboard.workDetail.tabs.${name}`);
            expect(rawText(locale, `metadata.pages.${name}`), name).toBe(tab);
        }
    });
});
