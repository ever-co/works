import { describeAreaStrings } from './area-strings';

/**
 * The budget card of an Agent (`dashboard.agentsPage.budgets`) wrote its heading, its refresh
 * button, the spend of the period against the cap, the share of the cap used and the dates of the
 * period in English in its code, so every translated page showed them in English.
 */
describeAreaStrings({
    name: 'Agent budget',
    root: 'dashboard.agentsPage.budgets',
    sameAsEnglishIn: {
        title: ['de', 'fr', 'it', 'nl'],
    },
});
