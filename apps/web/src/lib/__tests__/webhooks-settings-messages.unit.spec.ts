import { describeAreaStrings } from './area-strings';

/**
 * The Webhooks settings page (`dashboard.settings.webhooksPage`) existed only in en.json, so every
 * translated page showed it in English: the endpoint list and its columns, the new endpoint dialog,
 * the signing secret shown once, pausing, testing, rotating and deleting an endpoint with their
 * confirmations, and the delivery history with its replay.
 */
describeAreaStrings({
    name: 'Webhooks settings',
    root: 'dashboard.settings.webhooksPage',
    /** The protocol name before a status code reads the same everywhere. */
    sameInEveryLocale: ['httpStatus'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        colActions: ['fr'],
        colEndpoint: ['es', 'id', 'it', 'pt'],
        colStatus: ['de', 'id', 'nl', 'pl', 'pt'],
        dStatus: ['de', 'id', 'nl', 'pl', 'pt'],
        description: ['fr'],
        title: ['de', 'es', 'fr', 'he', 'nl', 'pt'],
    },
    leafCount: 71,
});
