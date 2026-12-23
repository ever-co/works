import { describeAreaStrings } from './area-strings';

/** The settings of a plugin and the choice of the Git account. */
describeAreaStrings({
    name: 'Plugin settings',
    root: 'dashboard.plugins',
    sameAsEnglishIn: {
        title: ['de', 'fr', 'pt'],
        system: ['de', 'pl'],
        docs: ['fr'],
        documentation: ['fr'],
        'categories.git': [
            'bg',
            'de',
            'es',
            'fr',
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
        'categories.screenshot': ['de', 'it'],
        'categories.ai': ['bg', 'id', 'ja', 'ko', 'nl', 'pl', 'th', 'vi', 'zh'],
        'categories.deployment': ['nl'],
        'categories.pipeline': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pt', 'vi'],
        'modelSelect.context': ['es', 'fr', 'he', 'id', 'it', 'ja', 'nl', 'pt', 'th', 'tr', 'vi'],
        'settingsField.personalAccount': ['es'],
    },
    leafCount: 149,
});

describeAreaStrings({
    name: 'Git account choice',
    root: 'dashboard.gitProvider',
    sameInEveryLocale: ['selector.managed.title'],
    leafCount: 36,
    numericValues: { count: 3 },
    requirePluralForms: true,
});
