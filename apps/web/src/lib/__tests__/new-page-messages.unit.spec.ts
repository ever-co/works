import { describeAreaStrings } from './area-strings';

/**
 * The New page (`dashboard.newPage`) was partly English in every translated locale: the prompt,
 * the kind chips and their descriptions, the three cards and the toasts. Several locales also
 * still showed an older English sentence there.
 */
describeAreaStrings({
    name: 'New page',
    root: 'dashboard.newPage',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'chips.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'chips.app': ['de', 'es', 'it', 'nl'],
        'chips.blog': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'chips.directory': ['it', 'nl'],
        'chips.idea': ['es', 'it'],
        'chips.mission': ['de', 'fr'],
        'chips.repo': ['de', 'it', 'nl'],
        'chips.task': ['it', 'vi'],
        'chips.website': ['de', 'nl'],
    },
    gapsToFillIn: ['examples.landing-page.comparison'],
    leafCount: 114,
});
