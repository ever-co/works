import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { rawText } from './locale-messages';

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

/** Dismissing an Idea rejects it, so the button says the verb of the Ideas page's Dismissed filter. */
const DISMISS_WORDS = [
    { locale: 'id', word: 'tolak' },
    { locale: 'tr', word: 'redde' },
];

describe('Proposals: the Dismiss action', () => {
    it.each(DISMISS_WORDS)(
        'says "$word" as the Dismissed filter does in $locale',
        ({ locale, word }) => {
            const filter = rawText(locale, 'dashboard.ideasPage.filters.dismissed');
            const action = rawText(locale, 'dashboard.proposals.actions.dismiss');
            const actionName = rawText(locale, 'dashboard.proposals.actions.dismissAria');

            expect(filter.toLowerCase()).toContain(word);
            expect(action.toLowerCase()).toContain(word);
            expect(actionName.toLowerCase()).toContain(word);
        },
    );
});
