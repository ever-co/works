import { describeAreaStrings } from './area-strings';

/**
 * The Live Feed (`dashboard.feed`): one sentence per event, its filters, the agent picker and the empty and
 * error states were in English on translated pages.
 */
describeAreaStrings({
    name: 'Live Feed',
    root: 'dashboard.feed',
    sameInEveryLocale: ['actors.system', 'time.withinWeek', 'time.absolute', 'narration.fallback'],
    sameAsEnglishIn: {
        'kinds.problem': ['pl'],
        'kinds.system': ['pl'],
    },
});
