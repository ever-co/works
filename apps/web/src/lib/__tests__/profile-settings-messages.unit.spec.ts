import { describeAreaStrings } from './area-strings';

/**
 * The Profile settings page (`dashboard.settings.profile`) still had English texts in every
 * translated locale, among them the time zone setting and the committer identity.
 */
describeAreaStrings({
    name: 'Profile settings',
    root: 'dashboard.settings.profile',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['timeZone.utc'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'fields.email': ['id', 'it', 'vi'],
        'fields.name': ['de'],
    },
    leafCount: 32,
});
