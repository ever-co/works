import { describeAreaStrings } from './area-strings';

/**
 * The activity section of a Task (`dashboard.tasksPage.activity`) read English in every translated locale.
 * Its `rows` say what each row of a Task's activity records, on the Task page and on the Activity page.
 */
describeAreaStrings({
    name: 'Task activity',
    root: 'dashboard.tasksPage.activity',
    leafCount: 31,
    sameInEveryLocale: ['rows.line'],
    sameAsEnglishIn: {
        'rows.fields.description': ['fr'],
        'rows.fields.labels': ['nl'],
    },
});
