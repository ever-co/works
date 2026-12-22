import { describeAreaStrings } from './area-strings';

/**
 * The claim page (`claim`), where someone accepts an invitation to a Work or takes ownership of
 * it, was written in English in its code: its title, the reasons an invitation cannot be used, the
 * heading, the accept button and what happens after accepting. Every leaf must exist in each
 * bundle with its own text, keep the English placeholders, plural and rich-text tags, and format.
 */
describeAreaStrings({
    name: 'claim page',
    root: 'claim',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'page.upstream': ['de', 'nl'],
    },
    leafCount: 31,
    /** Placeholders that select a plural form. */
    numericValues: { count: 3 },
});
