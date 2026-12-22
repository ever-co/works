import { describeAreaStrings } from './area-strings';

/**
 * The integration keys section of the API keys settings (`dashboard.settings.apiKeys.integration`)
 * existed only in en.json, so every translated page showed it in English: the list, its kinds and
 * columns, the creation dialog and its scopes, the one-time reveal, revoking and the errors. Every
 * leaf must exist in each bundle with its own text, keep the English placeholders and format.
 */
describeAreaStrings({
    name: 'integration keys',
    root: 'dashboard.settings.apiKeys.integration',
    /** Product names, the same in every language. */
    sameInEveryLocale: ['dialog.presets.ever-gauzy', 'kinds.ever-gauzy', 'kinds.ever-si'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'columns.actions': ['fr'],
        'columns.name': ['de'],
        'dialog.expirationLabel': ['fr'],
        'dialog.nameLabel': ['de'],
        'kinds.generic': ['de'],
    },
    leafCount: 63,
    /** Placeholders that select a plural form. */
    numericValues: { count: 3 },
});
