import { describeAreaStrings } from './area-strings';

/**
 * The Job runtime settings page (`dashboard.settings.jobRuntime`) read English in every translated
 * locale: the runtime a workspace's jobs run on, the provider and mode choice, the credentials and
 * their secret reference, the current configuration readout and the save and reset messages. The
 * credential fields of each provider followed later, with the form that shows them.
 */
describeAreaStrings({
    name: 'Job runtime settings',
    root: 'dashboard.settings.jobRuntime',
    /**
     * An example secret reference, and the names of fields as the provider's own console shows
     * them, so people find the value to copy there.
     */
    sameInEveryLocale: [
        'credentials.secretRefPlaceholder',
        'bullmq.fields.redisUrlLabel',
        'temporal.fields.namespaceLabel',
        'inngest.fields.eventKeyLabel',
        'inngest.fields.signingKeyLabel',
    ],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'fields.modeLabel': ['fr', 'id'],
        'fields.providerLabel': ['it', 'nl'],
        'readout.no': ['es', 'it'],
    },
    /** No screen reads it, and its JSON braces are not a valid message. */
    notRendered: ['credentials.jsonPlaceholder'],
    leafCount: 99,
});
