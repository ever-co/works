import { describeAreaStrings } from './area-strings';

/**
 * Six kinds of Work (`dashboard.workKind`: website, landing page, blog, directory, awesome
 * repository and company) were English in every translated locale.
 */
describeAreaStrings({
    name: 'Work kind',
    root: 'dashboard.workKind',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['default'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        app: ['de', 'es', 'it', 'nl', 'pt'],
        blog: ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        directory: ['it', 'nl'],
        label: ['fr', 'nl'],
        project: ['nl'],
        repo: ['de', 'it', 'nl'],
        website: ['de', 'nl'],
    },
    leafCount: 14,
});
