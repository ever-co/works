import { describeAreaStrings } from './area-strings';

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
