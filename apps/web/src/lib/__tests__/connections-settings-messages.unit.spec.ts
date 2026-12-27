import { describeAreaStrings } from './area-strings';

/**
 * The Connections settings page (`dashboard.settings.connections`) read English in every translated
 * locale, and 20 of its texts existed only in en.json: the list of external MCP servers, the add form
 * with its auth headers, the connection test, the health banner and the delete confirmation.
 */
describeAreaStrings({
    name: 'Connections settings',
    root: 'dashboard.settings.connections',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['form.ever-pinler', 'form.streamableHttp'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'form.external-seo': ['ja', 'ko', 'th', 'vi', 'zh'],
        'form.name': ['de'],
        'form.transport': ['de', 'fr'],
    },
    leafCount: 42,
});
