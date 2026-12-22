import { checkTranslatedStrings } from './translated-strings-check';

/**
 * Several browser tab titles (Billing, Catalog, Help, About and others) were in English on translated pages.
 */
checkTranslatedStrings({
    name: 'page title strings',
    roots: ['metadata'],
    unused: [
        'metadata.pages.runs',
        'metadata.pages.jobRuntime',
        'metadata.pages.discover',
        'metadata.pages.schedules',
    ],
    minimumLeaves: 35,
    sameInEveryLocale: ['metadata.pages.generator'],
    sameAsEnglishIn: {
        'metadata.pages.dashboard': ['de', 'it', 'nl'],
        'metadata.pages.items': ['nl'],
        'metadata.pages.plugins': ['de', 'fr'],
        'metadata.pages.catalogWorkflows': ['de', 'fr', 'nl'],
    },
});
