import { describeAreaStrings } from './area-strings';

/**
 * The Mission page (`dashboard.missionDetail`) was partly English in every translated locale: its
 * back link and sections, the actions, the attached Works, the team, the outcomes, the clone and
 * complete dialogs, the empty states and the toasts.
 */
describeAreaStrings({
    name: 'Mission detail',
    root: 'dashboard.missionDetail',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['attachedWorks.workLabel'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'agentsTab.title': ['fr'],
        'guardrails.title': ['de'],
        'liveRuns.idea': ['es', 'it'],
        'output.ideas': ['es'],
        'output.title': ['it'],
        'sections.ideas': ['es'],
        'tabs.agents': ['fr'],
        'team.agents': ['fr'],
    },
    leafCount: 225,
});
