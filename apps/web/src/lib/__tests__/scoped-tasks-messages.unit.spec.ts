import { describeAreaStrings } from './area-strings';

describeAreaStrings({
    name: 'the Tasks tab of a Work, a Mission and an Idea',
    root: 'dashboard.tasksPage.scopedSection',
    sameAsEnglishIn: { rowMenuColumn: ['fr'] },
    numericValues: { count: 3, done: 1, total: 4 },
    requirePluralForms: true,
});
