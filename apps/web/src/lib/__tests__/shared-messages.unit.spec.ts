import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The title and description editor of a record, the Markdown field and the page footer, shared by many
 * screens, and two messages about creating and deleting a Work were in English on translated pages.
 */
checkTranslatedStrings({
    name: 'shared strings',
    roots: ['common', 'actions'],
    minimumLeaves: 200,
    sameInEveryLocale: [
        'common.footer.api',
        'common.markdown.counter',
        'common.markdown.modeMarkdown',
    ],
    sameAsEnglishIn: {
        'common.ui.no': ['es', 'it'],
        'common.visibility.public': ['fr'],
        'common.footer.build': ['de', 'id', 'it', 'nl'],
        'common.footer.web': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'common.markdown.modeLabel': ['es', 'id', 'it', 'nl', 'pt'],
        'common.markdown.toolbar.link': ['de', 'it', 'nl', 'pl', 'pt'],
        'common.recordEdit.descriptionLabel': ['fr'],
    },
});
