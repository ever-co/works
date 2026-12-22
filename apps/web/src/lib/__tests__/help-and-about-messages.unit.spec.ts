import { describeAreaStrings } from './area-strings';

/**
 * The Help drawer, the About page, What's new and the list of what runs next on Home (`dashboard.helpCenter`,
 * `dashboard.about`, `dashboard.whatsNew`, `dashboard.soon`) were in English on translated pages.
 */
describeAreaStrings({
    name: "Help, About, What's new and Soon",
    root: 'dashboard.helpCenter',
    sameAsEnglishIn: {
        tabLabel: ['es', 'pt'],
    },
    notRendered: ['needsOwnerAccess'],
});

describeAreaStrings({
    name: "Help, About, What's new and Soon",
    root: 'dashboard.about',
    sameInEveryLocale: ['version.api', 'learnMore.website', 'learnMore.docs', 'learnMore.company'],
    sameAsEnglishIn: {
        'environment.build': ['de', 'fr', 'id', 'it', 'nl'],
        'environment.builds.production': ['fr', 'vi'],
        'environment.names.local': ['es', 'fr', 'pt'],
        'environment.names.prod': ['fr', 'vi'],
        'github.repository': ['de', 'it', 'nl'],
        'github.releases': ['de', 'nl'],
        'github.issues': ['de', 'es', 'fr', 'nl'],
        'github.pullRequests': ['es', 'fr', 'nl'],
    },
});

describeAreaStrings({
    name: "Help, About, What's new and Soon",
    root: 'dashboard.whatsNew',
    sameAsEnglishIn: {
        'filters.platform': ['id', 'nl', 'tr'],
    },
});

describeAreaStrings({
    name: "Help, About, What's new and Soon",
    root: 'dashboard.soon',
    sameInEveryLocale: ['source.work'],
    sameAsEnglishIn: {
        'source.mission': ['de', 'fr'],
        'source.agentHeartbeat': ['fr', 'id', 'it', 'nl', 'pt'],
        'source.inboundTrigger': ['it', 'nl'],
        statusError: ['es'],
    },
});
