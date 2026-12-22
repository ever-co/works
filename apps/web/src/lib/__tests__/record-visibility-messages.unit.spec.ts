import { checkTranslatedStrings } from './translated-strings-check';

/**
 * Who can see a Mission, a Goal or a Task (the list filter, the select on the page and its Teams) was in
 * English on every translated page.
 */
checkTranslatedStrings({
    name: 'record visibility strings',
    roots: ['recordVisibility'],
    minimumLeaves: 24,
    sameAsEnglishIn: {
        'recordVisibility.control.team': ['de', 'it', 'nl'],
        'recordVisibility.teams.label': ['de', 'nl'],
    },
    numericValues: { count: 3 },
});
