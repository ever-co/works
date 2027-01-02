import { describeAreaStrings } from './area-strings';

/**
 * Who can see a Mission, a Goal or a Task (the list filter, the select on the page and its Teams) was in
 * English on every translated page.
 */
describeAreaStrings({
    name: 'Record visibility',
    root: 'recordVisibility',
    sameAsEnglishIn: {
        'control.team': ['de', 'it', 'nl'],
        'teams.label': ['de', 'nl'],
    },
    numericValues: { count: 3 },
});
