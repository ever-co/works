import { describeAreaStrings } from './area-strings';

/**
 * The Runs view (`dashboard.runsPage`): the list of agent runs in a day, week or month, its filters and
 * totals, the receipt of one run and the keyboard shortcuts. The whole group was missing from every
 * translated bundle, so the view showed in English.
 */
describeAreaStrings({
    name: 'Runs page',
    root: 'dashboard.runsPage',
    sameInEveryLocale: ['receipt.work'],
    sameAsEnglishIn: {
        'columns.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'filters.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'filters.label': ['nl'],
        'filters.tool': ['de', 'nl'],
        'granularity.week': ['nl'],
        'rail.runs': ['nl'],
        'rail.tokens': ['es', 'nl', 'pt'],
        'receipt.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'receipt.credits': ['nl'],
        'receipt.creditsLabel': ['de', 'nl'],
        'receipt.mission': ['de', 'fr'],
        'receipt.task': ['it', 'vi'],
        'receipt.tokens': ['es', 'nl', 'pt'],
        'table.caption': ['nl'],
        title: ['nl'],
        'trigger.manual': ['es', 'id', 'pt'],
        'trigger.task': ['it', 'vi'],
    },
    notRendered: ['refresh'],
    numericValues: { count: 3, days: 3, messages: 3, toolCalls: 2 },
});
