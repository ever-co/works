import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The Organization settings (vision, members, Company SI, merge policy), the dialogs that create or register
 * one and the first-run banner were in English on translated pages.
 */
checkTranslatedStrings({
    name: 'organization strings',
    roots: ['organizations'],
    minimumLeaves: 154,
    sameInEveryLocale: [
        'organizations.settings.companySi.title',
        'organizations.settings.members.emailPlaceholder',
        'organizations.create.namePlaceholder',
        'organizations.registerCompany.namePlaceholder',
        'organizations.registerCompany.countryCodePlaceholder',
    ],
    sameAsEnglishIn: {
        'organizations.settings.companySi.sources': ['fr'],
        'organizations.settings.visionLabel': ['de', 'fr'],
        'organizations.switcher.personal': ['es'],
        'organizations.create.visionLabel': ['de', 'fr'],
        'organizations.create.nameLabel': ['de'],
        'organizations.create.slugPreview': [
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
    },
});
