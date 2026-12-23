import { describeAreaStrings } from './area-strings';

/** The line at the bottom of every page. */
describeAreaStrings({
    name: 'Footer',
    root: 'common.footer',
    sameInEveryLocale: ['api'],
    sameAsEnglishIn: {
        build: ['de', 'id', 'it', 'nl'],
        web: ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
    },
    leafCount: 6,
});
