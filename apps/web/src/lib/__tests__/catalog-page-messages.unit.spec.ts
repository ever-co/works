import { describeAreaStrings } from './area-strings';

/**
 * The Catalog (`dashboard.catalogPage`): the page of playbooks, skills, workflows and templates, a
 * playbook with its steps and limits, and the saved workflows with their run history. The whole group
 * was missing from every translated bundle, so the pages showed in English.
 */
describeAreaStrings({
    name: 'Catalog page',
    root: 'dashboard.catalogPage',
    leafCount: 152,
    sameInEveryLocale: ['card.ariaLabel', 'detail.version'],
    sameAsEnglishIn: {
        'categories.inbox': ['nl'],
        'cost.high': ['nl'],
        'cost.low': ['nl'],
        'cost.medium': ['nl'],
        'detail.artefactKinds.mission': ['de', 'fr', 'zh'],
        'detail.artefactKinds.task': ['it', 'vi'],
        'detail.optional': ['de'],
        'detail.tokenRange': ['nl'],
        'sections.playbooks': ['de', 'es', 'fr', 'nl'],
        'sections.workflows': ['de', 'fr', 'nl'],
        'workflows.backToList': ['de', 'fr', 'nl'],
        'workflows.nodeOk': ['pt'],
        'workflows.output': ['it'],
        'workflows.runLabel': ['nl'],
        'workflows.runs': ['nl'],
    },
});
