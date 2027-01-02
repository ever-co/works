import { describeAreaStrings } from './area-strings';

/** The sync entries in the activity of a Work were in English. */
describeAreaStrings({
    name: 'Sync entries of a Work',
    root: 'dashboard.workDetail.activity.sync',
    leafCount: 8,
    sameAsEnglishIn: {
        files: ['it'],
        'source.manual': ['es', 'id', 'pt'],
        'source.webhook': [
            'de',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'ja',
            'nl',
            'pl',
            'pt',
            'tr',
            'vi',
            'zh',
        ],
    },
    numericValues: { count: 5 },
    requirePluralForms: true,
});
