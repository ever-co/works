import { describeAreaStrings } from './area-strings';

/** The frame around every page and the small blocks of the dashboard. */
describeAreaStrings({
    name: 'Page header',
    root: 'dashboard.header',
    sameAsEnglishIn: {
        'onboarding.badge': ['id'],
        'notifications.title': ['fr'],
        'help.tabs.tips': ['id', 'nl'],
        'help.tabs.faq': ['de', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'th', 'vi'],
        'help.onboarding.title': ['id'],
        'help.links.docs': ['fr'],
        'help.version': [
            'ar',
            'bg',
            'de',
            'es',
            'fr',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'help.system.title': ['de', 'pl'],
    },
    leafCount: 64,
});

describeAreaStrings({
    name: 'Side menu',
    root: 'dashboard.sidebar',
    sameInEveryLocale: ['aiChat', 'navigation.memory'],
    sameAsEnglishIn: {
        menu: ['fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
        'navigation.dashboard': ['de', 'it', 'nl'],
        'navigation.inbox': ['it', 'nl'],
        'navigation.runs': ['nl'],
        'navigation.missions': ['fr'],
        'navigation.ideas': ['es'],
        'navigation.tasks': ['vi'],
        'navigation.agents': ['fr', 'vi'],
        'navigation.meetings': ['de'],
        'navigation.plugins': ['de', 'fr'],
        'navigation.skills': ['vi'],
        'navigation.teams': ['de', 'nl'],
        'profileMenu.support': ['de', 'fr'],
    },
    leafCount: 41,
});

describeAreaStrings({
    name: 'Dashboard numbers',
    root: 'dashboard.stats',
    sameAsEnglishIn: {
        agents: ['fr'],
        teams: ['de', 'nl'],
    },
    notRendered: ['tasksNoBlockers'],
    leafCount: 12,
});

describeAreaStrings({
    name: 'Agents block',
    root: 'dashboard.agentsPreview',
    sameAsEnglishIn: {
        title: ['fr'],
        'scope.mission': ['de', 'fr'],
        'scope.work': ['hi', 'id', 'it', 'ja', 'ko', 'nl', 'th', 'tr', 'vi', 'zh'],
        'scope.idea': ['es', 'it'],
    },
    leafCount: 11,
});

describeAreaStrings({
    name: 'Approvals',
    root: 'dashboard.approvals',
    sameAsEnglishIn: {
        'actionType.other': ['fr'],
    },
    leafCount: 24,
});

describeAreaStrings({
    name: 'Attention list',
    root: 'dashboard.attention',
    leafCount: 14,
});

describeAreaStrings({
    name: 'Budget summary',
    root: 'dashboard.budgetSummary',
    sameInEveryLocale: ['period'],
    notRendered: ['loading', 'empty'],
    leafCount: 7,
});

describeAreaStrings({
    name: 'Spend blocks',
    root: 'dashboard.budgets',
    leafCount: 9,
});

describeAreaStrings({
    name: 'Licence notice',
    root: 'dashboard.licenceNotice',
    leafCount: 8,
    numericValues: { used: 3, covered: 3, gap: 3, price: 3, included: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Account deletion block',
    root: 'dashboard.dangerZone',
    leafCount: 27,
});
