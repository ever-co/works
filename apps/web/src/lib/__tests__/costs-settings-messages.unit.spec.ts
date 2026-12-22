import { describeAreaStrings } from './area-strings';

/**
 * The Costs settings page (`dashboard.settings.costs`) read English in every translated locale: the
 * spend window, the tiles, the daily chart and the tables by Agent, model and run.
 */
describeAreaStrings({
    name: 'Costs settings',
    root: 'dashboard.settings.costs',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'byAgent.colAgent': ['de', 'fr', 'nl', 'pl'],
        'byAgent.colRuns': ['nl'],
        'topRuns.colAgent': ['de', 'fr', 'nl', 'pl'],
        'topRuns.colModel': ['id', 'nl', 'pl', 'tr'],
        'topRuns.colStatus': ['de', 'id', 'nl', 'pl', 'pt'],
        'topRuns.colTask': ['it', 'vi'],
        'topRuns.runHint': ['nl'],
    },
    leafCount: 40,
});
