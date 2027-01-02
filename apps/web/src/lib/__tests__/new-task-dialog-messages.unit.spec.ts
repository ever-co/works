import { describeAreaStrings } from './area-strings';

/**
 * The new Task dialog (`dashboard.tasksPage.newDialog`) was partly English in every translated locale:
 * its title and fields, the priorities, the labels and the branch name.
 */
describeAreaStrings({
    name: 'New Task dialog',
    root: 'dashboard.tasksPage.newDialog',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: ['branchNamePlaceholder', 'priorityP1', 'priorityP2', 'work'],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        description: ['fr'],
        labels: ['de', 'nl'],
        priorityP0: ['fr', 'nl'],
    },
    leafCount: 56,
});
