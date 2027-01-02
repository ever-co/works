import { describeAreaStrings } from './area-strings';

/** The page of a Team with what belongs to it, and the terminal of an Agent's run. */
describeAreaStrings({
    name: 'Teams',
    root: 'dashboard.teamsPage',
    sameInEveryLocale: ['detail.resourceTypeWork'],
    sameAsEnglishIn: {
        title: ['de', 'nl'],
        'card.agents': ['fr'],
        'newDialog.nameLabel': ['de'],
        'newDialog.descriptionLabel': ['fr'],
        'detail.managerLabel': ['de', 'fr', 'it', 'nl'],
        'detail.addMemberTypeLabel': ['fr', 'nl'],
        'detail.addMemberAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'detail.roleLead': ['nl'],
        'detail.addResourceTypeLabel': ['fr', 'nl'],
        'detail.resourceTypeAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'detail.resourceGroupWork': [
            'ar',
            'bg',
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'nl',
            'pl',
            'pt',
            'ru',
            'tr',
            'uk',
        ],
        'detail.resourceGroupAgent': ['fr'],
        'detail.resourceGroupMission': ['fr'],
        'detail.resourceGroupIdea': ['es'],
        'settings.nameLabel': ['de'],
        'settings.descriptionLabel': ['fr'],
    },
    leafCount: 80,
    numericValues: { count: 3 },
    requirePluralForms: true,
});

describeAreaStrings({
    name: 'Run terminal',
    root: 'dashboard.terminal',
    sameAsEnglishIn: {
        stateAttached: ['de', 'nl'],
    },
    leafCount: 13,
});
