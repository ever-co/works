import { describeAreaStrings } from './area-strings';

/**
 * The search window opened with Ctrl K (`dashboard.commandPalette`), with the hidden words that find each
 * command, was in English on translated pages.
 */
describeAreaStrings({
    name: 'Command palette',
    root: 'dashboard.commandPalette',
    sameInEveryLocale: ['triggerHintMac', 'triggerHintOther', 'groups.memory'],
    sameAsEnglishIn: {
        'groups.recent': ['nl'],
        'groups.missions': ['fr'],
        'groups.tasks': ['vi'],
        'groups.agents': ['fr', 'vi'],
        'groups.ideas': ['es'],
        'groups.skills': ['vi'],
        'groups.teams': ['de', 'nl'],
        'groups.runs': ['nl'],
        'groups.meetings': ['de'],
        'groups.computers': ['nl'],
    },
});
