import { describeAreaStrings } from './area-strings';

/**
 * The Ever Gauzy integration page (`dashboard.settings.everGauzy`) existed only in English: the
 * connection steps, the API URL, the integration keys with their creation and revocation, and the
 * webhooks a revoked key stops.
 */
describeAreaStrings({
    name: 'Ever Gauzy settings',
    root: 'dashboard.settings.everGauzy',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['title'],
    leafCount: 31,
});
