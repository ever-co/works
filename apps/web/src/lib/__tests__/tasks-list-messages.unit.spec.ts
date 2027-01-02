import { describeAreaStrings } from './area-strings';

/**
 * The Tasks list and its filters (`dashboard.tasksPage.list`) kept a few English texts in the
 * translated locales.
 */
describeAreaStrings({
    name: 'Tasks list',
    root: 'dashboard.tasksPage.list',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'filter.label': ['de', 'id', 'nl'],
        'filter.labelPlaceholder': ['id', 'nl'],
        'filter.status': ['de', 'id', 'nl', 'pl', 'pt'],
        kanban: ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr'],
    },
    leafCount: 19,
});
