import { expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeMessages } from './locale-messages';

/** What a new person reads first: the setup wizard, the window of the first generation and the pages around them. */
describeAreaStrings({
    name: 'Setup wizard',
    root: 'onboarding.setup',
    sameInEveryLocale: ['badges.byok', 'console.providers.line'],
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
        'console.providers.pipeline': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pt', 'th', 'vi'],
        'console.providers.screenshot': ['de', 'it', 'nl'],
    },
    leafCount: 219,
    numericValues: { limit: 3, count: 3 },
    requirePluralForms: true,
});

/** Without the marks, the quotation mark or full stop beside an English name jumps to its other end. */
it.each(['ar', 'he'])('keeps a name and a server message in one piece in %s', (locale) => {
    const { console: texts, leaving, quickStart } = localeMessages(locale).onboarding.setup;

    expect(texts.step).toContain('\u2068{name}\u2069');
    expect(texts.lines.created).toContain('\u2068{name}\u2069');
    expect(texts.lines.failed).toContain('\u2068{error}\u2069');
    expect(texts.providers.line).toContain('\u2068{message}\u2069');
    expect(leaving.workTitle).toContain('\u2068{name}\u2069');
    expect(quickStart.filesNotAdded).toContain('\u2068{names}\u2069');
});
