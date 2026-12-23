import { describeAreaStrings } from './area-strings';

/** What a new person reads first: the setup wizard, the window of the first generation and the pages around them. */
describeAreaStrings({
    name: 'Setup wizard',
    root: 'onboarding.setup',
    sameInEveryLocale: ['badges.byok'],
    sameAsEnglishIn: {
        'steps.communication': ['fr'],
        'connect.optional': ['de'],
        'quickStart.ai': ['bg', 'hi', 'id', 'ja', 'ko', 'nl', 'pl', 'th', 'vi', 'zh'],
        'quickStart.hosting': ['de', 'id', 'it', 'nl', 'pl'],
        'kinds.website': ['de', 'nl'],
        'kinds.landing-page': ['it'],
        'kinds.blog': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'create.prompt': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
        'create.kind': ['nl'],
    },
    leafCount: 200,
    numericValues: { limit: 3, count: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Browser tab of the setup',
    root: 'metadata.pages',
    groups: ['onboarding'],
    leafCount: 1,
});
