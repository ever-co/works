import { describeAreaStrings } from './area-strings';

/** The price list of the credits (`dashboard.settings.creditPriceList`) in every language. */
describeAreaStrings({
    name: 'Credit price list',
    root: 'dashboard.settings.creditPriceList',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        credits: ['nl'],
        'groups.data': ['id'],
        'groups.hosting': ['de', 'id', 'it', 'nl', 'pl'],
        versionOnly: ['de', 'fr'],
    },
    leafCount: 40,
    /** Placeholders given a number rather than a text token. */
    numericValues: { count: 3 },
});
