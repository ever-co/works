import { describeAreaStrings } from './area-strings';

describeAreaStrings({
    name: 'Task board',
    root: 'dashboard.tasksPage.board',
    sameAsEnglishIn: {
        diffUnknown: ['es', 'fr', 'it', 'nl'],
    },
    leafCount: 40,
    numericValues: { count: 3, days: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Task run menu',
    root: 'dashboard.tasksPage.runMenu',
    leafCount: 18,
});

describeAreaStrings({
    name: 'Task planning',
    root: 'dashboard.tasksPage.planning',
    sameAsEnglishIn: {
        section: ['nl'],
    },
    leafCount: 12,
});
