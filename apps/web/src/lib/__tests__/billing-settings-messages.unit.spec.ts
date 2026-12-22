import { describeAreaStrings } from './area-strings';

/**
 * The Billing settings (`dashboard.settings.billing`) read English in every translated locale: the
 * current plan and its period, the past-due notice, the plans, credits, the payment method page,
 * seats, pay-as-you-go usage, auto recharge, invoices, the credit ledger, the licence and the
 * return from checkout. Every leaf must exist in each bundle with its own text, keep the English
 * placeholders and format.
 */
describeAreaStrings({
    name: 'Billing settings',
    root: 'dashboard.settings.billing',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'credits.title': ['de', 'nl'],
        'invoices.colDate': ['fr'],
        'invoices.colStatus': ['de', 'id', 'nl', 'pl'],
        'invoices.colTotal': ['es', 'fr', 'id'],
        'ledger.colDate': ['fr'],
        'ledger.colDescription': ['fr'],
        'ledger.colType': ['fr', 'nl'],
        'payg.perCredit': ['nl'],
        'payg.tierRow': ['nl'],
        'payg.tierRowOpen': ['nl'],
        'plans.checkoutSeats.total': ['id'],
    },
    leafCount: 179,
    /** Placeholders given a number rather than a text token. */
    numericValues: { count: 3 },
});
