import { describeAreaStrings } from './area-strings';

/**
 * The Organization settings (vision, members, Company SI, merge policy), the dialogs that create or register
 * one and the first-run banner were in English on translated pages.
 */
describeAreaStrings({
    name: 'Organization',
    root: 'organizations',
    sameInEveryLocale: [
        'settings.companySi.title',
        'settings.members.emailPlaceholder',
        'create.namePlaceholder',
        'registerCompany.namePlaceholder',
        'registerCompany.countryCodePlaceholder',
    ],
    sameAsEnglishIn: {
        'settings.companySi.sources': ['fr'],
        'settings.visionLabel': ['de', 'fr'],
        'switcher.personal': ['es'],
        'create.visionLabel': ['de', 'fr'],
        'create.nameLabel': ['de'],
        'create.slugPreview': [
            'de',
            'es',
            'he',
            'id',
            'it',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
        ],
        'settings.agentEmail.platformLimit': ['id', 'nl', 'tr'],
        'settings.members.roles.admin': ['de', 'fr', 'id', 'it'],
    },
});
