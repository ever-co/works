import { describeAreaStrings } from './area-strings';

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
