import { describeAreaStrings } from './area-strings';

/**
 * The Skills screens (`dashboard.skillsPage`): the shelf, whether a Skill can do its job, its companion files and
 * the form for a new one were in English on translated pages.
 */
describeAreaStrings({
    name: 'Skills',
    root: 'dashboard.skillsPage',
    sameInEveryLocale: [
        'detail.work',
        'detail.invocation.placeholder',
        'newPage.invocationPlaceholder',
    ],
    sameAsEnglishIn: {
        'detail.instructions': ['fr'],
        'detail.agent': ['de', 'fr', 'nl', 'pl'],
        'detail.mission': ['de', 'fr'],
        'detail.idea': ['es', 'it'],
        'detail.files.kind.script': ['es', 'fr', 'it', 'nl', 'pt'],
        'shelf.sortName': ['de'],
        'shelf.tagsLabel': ['de', 'nl'],
        'readiness.kindTool': ['de', 'nl'],
        'readiness.columnName': ['de'],
        'readiness.columnStatus': ['de', 'id', 'nl'],
    },
    notRendered: [
        'title',
        'custom.summary',
        'custom.new',
        'custom.formTitle',
        'custom.title',
        'custom.titlePlaceholder',
        'custom.description',
        'custom.descriptionPlaceholder',
        'custom.create',
        'custom.creating',
        'custom.cancel',
        'custom.titleRequired',
        'custom.createFailed',
        'list.filter.scope',
    ],
});
