import { describeAreaStrings } from './area-strings';

/**
 * The title and description editor of a record, the Markdown field and the page footer, shared by many
 * screens, and two messages about creating and deleting a Work were in English on translated pages.
 */
describeAreaStrings({
    name: 'Shared record editor and footer',
    root: 'common',
    sameInEveryLocale: ['footer.api', 'markdown.counter', 'markdown.modeMarkdown'],
    sameAsEnglishIn: {
        'ui.no': ['es', 'it'],
        'visibility.public': ['fr'],
        'footer.build': ['de', 'fr', 'id', 'it', 'nl'],
        'footer.web': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'markdown.modeLabel': ['es', 'id', 'it', 'nl', 'pt'],
        'markdown.toolbar.link': ['de', 'it', 'nl', 'pl', 'pt'],
        'recordEdit.descriptionLabel': ['fr'],
    },
});

describeAreaStrings({
    name: 'Work action',
    root: 'actions',
});
