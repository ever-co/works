import { describeAreaStrings } from './area-strings';

/**
 * The Agent detail page and its Settings, Activity, Inbox, Skills and Instructions tabs wrote their
 * labels, messages and counts in English in their code, so every translated page showed them in
 * English and no count of the bundles noticed.
 */
describeAreaStrings({
    name: 'Agent pages',
    root: 'dashboard.agentsPage',
    groups: [
        'overview',
        'permissions',
        'settings.form',
        'settings.cadence',
        'settings.toast',
        'activity',
        'agentInbox',
        'skillBindings',
        'instructions',
        'instructionVersions',
        'createAgent',
        'scorecardEditor',
        'templatesPage',
    ],
    sameInEveryLocale: ['agentInbox.recipientsExample'],
    sameAsEnglishIn: {
        'activity.error': ['es'],
        'activity.metadata': ['id', 'nl'],
        'activity.run': ['nl'],
        'activity.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'activity.task': ['it', 'vi'],
        'activity.type': ['fr', 'nl'],
        'agentInbox.cc': ['de', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'nl', 'pt', 'tr', 'vi'],
        'agentInbox.inboundShort': ['nl'],
        'agentInbox.message': ['fr'],
        'agentInbox.optional': ['de'],
        'agentInbox.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'agentInbox.title': ['nl'],
        'agentInbox.via': ['fr', 'nl', 'pt'],
        'overview.heartbeat': ['it', 'pt'],
        'overview.manual': ['es', 'id', 'pt'],
        'settings.cadence.manual': ['es', 'id', 'pt'],
        'settings.form.model': ['id', 'nl', 'pl', 'tr'],
        'settings.form.name': ['de'],
        'settings.form.runtime': ['id', 'nl'],
        'skillBindings.targetAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'templatesPage.back': ['fr'],
    },
    numericValues: { count: 3, total: 40 },
    requirePluralForms: true,
});

/** The two ends of a last run that the Agent card and the detail page showed as stored. */
describeAreaStrings({
    name: 'Agent last run',
    root: 'dashboard.agentsPage.card',
    leftOut: [
        'cadencePrefix',
        'lastRun',
        'lastRunCancelled',
        'lastRunCompleted',
        'lastRunDispatchFailed',
        'lastRunFailed',
        'lastRunRecoveredStuck',
        'lastRunUnknown',
        'noCadence',
        'noTitle',
        'runs*',
        'scope*',
        'status*',
    ],
});
