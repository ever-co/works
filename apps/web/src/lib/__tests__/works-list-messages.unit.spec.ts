import { describeAreaStrings } from './area-strings';

/**
 * The Add button of the Work switcher (`dashboard.works.add`) was English in 14 translated
 * locales. The check reads the whole Works group.
 */
describeAreaStrings({
    name: 'Works list',
    root: 'dashboard.works',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['recent'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'kanban.items': ['nl'],
        'summary.totalWorks': ['id'],
        'viewMode.kanban': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
    },
    leafCount: 39,
});
