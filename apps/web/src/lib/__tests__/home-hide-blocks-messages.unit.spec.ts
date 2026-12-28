import { describeAreaStrings } from './area-strings';

/** Hiding blocks of Home and bringing them back (`dashboard.home.hideBlocks`) in every language. */
describeAreaStrings({
    name: 'Home: hidden blocks',
    root: 'dashboard.home.hideBlocks',
    sameAsEnglishIn: {},
    leafCount: 8,
    /** Placeholders given a number rather than a text token. */
    numericValues: { count: 2 },
});
