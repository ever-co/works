import { describeAreaStrings } from './area-strings';

/**
 * The Repositories settings page (`dashboard.settings.repositories`) read English in every translated
 * locale: the registry of repositories Agents can be granted, its table, the add and edit form with its
 * source, credential and environment tabs, and the save and delete messages.
 */
describeAreaStrings({
    name: 'Repositories settings',
    root: 'dashboard.settings.repositories',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['source.work'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'agentCard.title': ['de', 'nl'],
        'columns.name': ['de'],
        'columns.url': [
            'bg',
            'de',
            'es',
            'fr',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'credential.github-app': [
            'bg',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'ja',
            'nl',
            'pt',
            'ru',
            'th',
            'uk',
            'zh',
        ],
        'fields.description': ['fr'],
        'fields.name': ['de'],
        'source.github-app': [
            'bg',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'ja',
            'nl',
            'pt',
            'ru',
            'th',
            'uk',
            'zh',
        ],
        'source.manual': ['es', 'id', 'pt'],
        'tabs.general': ['es'],
        title: ['de', 'nl'],
    },
    leafCount: 58,
});
