import { describeAreaStrings } from './area-strings';

/**
 * The Task detail panel (`dashboard.tasksPage.detail`) was partly English in every translated locale:
 * its moves, the conversation, the attachments, the run controls and the run history.
 */
describeAreaStrings({
    name: 'Task detail',
    root: 'dashboard.tasksPage.detail',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['systemAuthor'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        agent: ['de', 'fr', 'nl', 'pl', 'vi'],
        attachmentRoleInitial: ['it'],
        conversation: ['fr'],
        description: ['fr'],
        details: ['de', 'nl'],
        labels: ['de', 'nl'],
        scope: ['nl'],
        scopeIdea: ['es', 'it'],
        scopeMission: ['de', 'fr'],
        status: ['de', 'id', 'nl', 'pl', 'pt'],
    },
    leafCount: 90,
});
