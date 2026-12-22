import { describeAreaStrings } from './area-strings';

/**
 * The Agents list, the tabs of one Agent, Sessions and the Agents Chart (`dashboard.agentsPage`,
 * `dashboard.agentsChartPage`), and the warning that no job runtime is set up (`dashboard.jobRuntimeBanner`), were
 * in English on translated pages.
 */
describeAreaStrings({
    name: 'Agents',
    root: 'dashboard.agentsPage',
    sameInEveryLocale: ['card.scopeWork', 'capabilities.accessLevels.scopes.work'],
    // `agent-pages-messages.unit.spec.ts` checks these, with their plural forms.
    leftOut: [
        'overview',
        'permissions',
        'settings.form',
        'settings.cadence',
        'settings.toast',
        'activity',
        'agentInbox',
        'skillBindings',
        'instructions',
        'createAgent',
        'scorecardEditor',
        'templatesPage',
    ],
    sameAsEnglishIn: {
        title: ['fr'],
        'scorecard.fields.target': ['id'],
        'card.scopeMission': ['de', 'fr'],
        'card.scopeIdea': ['es', 'it'],
        'card.statusError': ['es'],
        'newDialog.nameLabel': ['de'],
        'newDialog.teamLabel': ['de', 'it', 'nl'],
        'settings.orgCard.teamLabel': ['de', 'it', 'nl'],
        'guardrails.title': ['de'],
        'budgets.title': ['de', 'fr', 'it', 'nl'],
        'tabs.dashboard': ['de', 'it', 'nl'],
        'tabs.instructions': ['fr'],
        'tabs.budgets': ['de', 'fr'],
        'tabs.terminal': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr'],
        'tabs.computer': ['de', 'it', 'nl'],
        'tabs.inbox': ['nl'],
        'pageTabs.teams': ['de', 'nl'],
        'pageTabs.agents': ['fr'],
        'pageTabs.sessions': ['fr'],
        'sessions.title': ['fr'],
        'sessions.detail.viewTaskNamed': ['it', 'vi'],
        'sessions.detail.roleAgent': ['de', 'fr', 'nl', 'pl'],
        'sessions.detail.unknownTool': ['nl'],
        'sessions.detail.toolError': ['es'],
        'sessions.detail.toolArgs': ['fr'],
        'sessions.viewToggle.sessions': ['fr'],
        'capabilities.repositories.title': ['nl'],
        'capabilities.accessLevels.scopes.default': ['id', 'nl', 'tr'],
        'capabilities.accessLevels.scopes.tenant': ['id', 'it', 'nl', 'vi'],
        'capabilities.accessLevels.scopes.agent': ['fr', 'nl', 'pl'],
        'capabilities.initScript.bytes': [
            'de',
            'es',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'th',
            'tr',
            'vi',
            'zh',
        ],
    },
});

describeAreaStrings({
    name: 'Agents',
    root: 'dashboard.agentsChartPage',
});

describeAreaStrings({
    name: 'Agents',
    root: 'dashboard.jobRuntimeBanner',
});
