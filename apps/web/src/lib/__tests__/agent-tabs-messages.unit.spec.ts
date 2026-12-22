import { describeAreaStrings } from './area-strings';

/**
 * The tabs of an Agent's page (`dashboard.agentsPage.tabs`): Terminal, Collaborators and MCP Servers
 * read English in every translated locale, and Computer and Inbox had no copy at all, so they fell
 * back to English. Every tab label must exist in each bundle with its own text and format.
 */
describeAreaStrings({
    name: 'Agent tab',
    root: 'dashboard.agentsPage.tabs',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        budgets: ['de', 'fr'],
        computer: ['de', 'it', 'nl'],
        dashboard: ['de', 'it', 'nl'],
        inbox: ['nl'],
        instructions: ['fr'],
        terminal: ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr'],
    },
    leafCount: 12,
    /** No tab label takes a number. */
    numericValues: {},
});
