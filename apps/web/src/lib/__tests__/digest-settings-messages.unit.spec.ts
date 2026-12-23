import { describeAreaStrings } from './area-strings';

/**
 * The Digest settings page (`dashboard.settings.digest`) read English in every translated locale:
 * the scopes, the cadences, the fields, the actions and the save messages.
 */
describeAreaStrings({
    name: 'Digest settings',
    root: 'dashboard.settings.digest',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'scopes.personal': ['es'],
    },
    leafCount: 24,
});
