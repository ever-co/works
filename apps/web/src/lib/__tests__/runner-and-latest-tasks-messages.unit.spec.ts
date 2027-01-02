import { describeAreaStrings } from './area-strings';

/** The computers in the header and the latest Tasks on the dashboard. */
describeAreaStrings({
    name: 'Computers in the header',
    root: 'dashboard.runner',
    sameAsEnglishIn: {
        label: ['bg', 'de', 'es', 'fr', 'he', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
        'summary.offline': ['de', 'it', 'nl'],
        'nodeState.online': ['de', 'it', 'nl'],
        'nodeState.offline': ['de', 'it', 'nl'],
        'fields.daemonVersion': ['de', 'es', 'fr', 'he', 'id', 'it', 'nl', 'pt', 'vi'],
    },
    leafCount: 28,
});

describeAreaStrings({
    name: 'Latest Tasks',
    root: 'dashboard.recentTasks',
    leafCount: 8,
});
