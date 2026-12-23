import { describeAreaStrings } from './area-strings';

/**
 * The AI proposals panel (`dashboard.proposals`) was partly English in every translated locale:
 * its actions, the reasons a proposal failed, the empty and error texts.
 */
describeAreaStrings({
    name: 'Proposals',
    root: 'dashboard.proposals',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'header.title': ['es'],
        'header.titleWithName': ['es'],
    },
    leafCount: 21,
});
