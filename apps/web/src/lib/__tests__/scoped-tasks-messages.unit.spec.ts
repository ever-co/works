import { describeAreaStrings } from './area-strings';

describeAreaStrings({
    name: 'the Tasks tab of a Work, a Mission and an Idea',
    root: 'dashboard.tasksPage.scopedSection',
    sameAsEnglishIn: {
        rowMenuColumn: ['fr'],
        'columns.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'columns.slug': ['de', 'es', 'fr', 'he', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi', 'zh'],
    },
    numericValues: { count: 3, done: 1, total: 4 },
    requirePluralForms: true,
});
