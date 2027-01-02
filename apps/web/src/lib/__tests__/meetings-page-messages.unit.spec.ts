import { describeAreaStrings } from './area-strings';

/**
 * The list of meetings and the form for a new one were in English on every translated page, next to
 * the page of one meeting, which was already translated.
 */
describeAreaStrings({
    name: 'Meetings list',
    root: 'dashboard.meetingsPage',
    sameInEveryLocale: ['sources.zoom', 'sources.google-meet'],
    sameAsEnglishIn: {
        title: ['de'],
        'sources.import': ['de', 'nl', 'pl'],
        'sources.manual': ['es', 'id', 'pt'],
        'filterBar.source': ['fr'],
        'badges.transcript': ['nl'],
    },
    numericValues: { count: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'New meeting',
    root: 'dashboard.meetingNew',
    sameInEveryLocale: ['sources.zoom', 'sources.google-meet'],
    sameAsEnglishIn: {
        'sources.import': ['de', 'nl', 'pl'],
        'sources.manual': ['es', 'id', 'pt'],
        'fields.source': ['fr'],
        'fields.participants': ['fr'],
        'sections.participants': ['fr'],
        'sections.transcript': ['nl'],
    },
});
