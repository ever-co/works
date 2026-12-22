import { describeAreaStrings } from './area-strings';

/**
 * The Environments settings page (`dashboard.settings.environments`) read English in every translated
 * locale: the list of runtime environments, the editor with its packages and networking choice, the
 * status labels and the save and delete messages.
 */
describeAreaStrings({
    name: 'Environments settings',
    root: 'dashboard.settings.environments',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'fields.description': ['fr'],
        'fields.name': ['de'],
        'table.name': ['de'],
        'table.status': ['de', 'id', 'nl', 'pl', 'pt'],
    },
    leafCount: 44,
});
