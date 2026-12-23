import { describeAreaStrings } from './area-strings';

/**
 * The Fleet settings (`dashboard.settings.fleet`) read English in every translated locale: the
 * machines that run a workspace's jobs, enrollment tokens and the install handoff, node controls
 * and capabilities, the job queue, routing, the cost ceiling, the kill switch and panic controls,
 * worker states, model throttles, housekeeping, lifecycle and limits. Every leaf must exist in
 * each bundle with its own text, keep the English placeholders and format.
 */
describeAreaStrings({
    name: 'Fleet settings',
    root: 'dashboard.settings.fleet',
    /** The feature's name, the Work product name and a bare placeholder read the same everywhere. */
    sameInEveryLocale: ['jobs.outcomeText', 'routing.scopes.work', 'title'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'actions.details': ['de', 'nl'],
        'cluster.roles': ['es'],
        'handoff.downloadsTitle': ['nl', 'pt'],
        'jobs.summaryAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'jobs.summaryTask': ['it', 'vi'],
        'kinds.k8s': ['de', 'fr', 'it', 'nl', 'pt'],
        'routing.modes.cloud.label': ['de', 'fr', 'id', 'it', 'nl'],
        'routing.scopes.user': ['it', 'nl'],
        'statuses.offline': ['de', 'it', 'nl'],
        'statuses.online': ['de', 'it', 'nl'],
        'table.name': ['de'],
        'table.platform': ['id', 'nl', 'tr'],
        'table.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'table.worker': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ru'],
    },
    leafCount: 275,
    /** Placeholders that select a plural form. */
    numericValues: { count: 3, nodes: 2, jobs: 4 },
});
