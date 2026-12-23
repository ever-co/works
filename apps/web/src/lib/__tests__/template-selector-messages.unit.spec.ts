import { describeAreaStrings } from './area-strings';

/**
 * The template picker of the Work forms (`dashboard.templateSelector`) showed its chip types and
 * the Blueprints group in English in every translated locale.
 */
describeAreaStrings({
    name: 'Template selector',
    root: 'dashboard.templateSelector',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['chipType.awesome', 'optionLabel'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'chipType.blog': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'chipType.directory': ['it', 'nl'],
        'chipType.landing': ['th'],
        'chipType.website': ['de', 'nl'],
        defaultBadge: ['id'],
        groupBlueprints: ['de', 'es', 'fr', 'he', 'nl', 'pt', 'th', 'uk', 'vi'],
        label: ['id'],
        'origin.standard': ['de', 'fr', 'it'],
    },
    leafCount: 31,
});
