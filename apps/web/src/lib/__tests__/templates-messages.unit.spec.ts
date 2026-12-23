import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { rawText } from './locale-messages';

/**
 * The Templates page (`dashboard.templates`) was partly English in every translated locale: the
 * kind switcher, the cards, the customize, sync and template dialogs and their messages.
 */
describeAreaStrings({
    name: 'Templates',
    root: 'dashboard.templates',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: [
        'dialog.betaBranchPlaceholder',
        'dialog.branchPlaceholder',
        'dialog.previewImagePlaceholder',
        'dialog.repositoryUrlPlaceholder',
    ],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'archiveDialog.templateLabel': ['id'],
        'card.betaBranch': ['ar', 'de', 'es', 'id', 'it', 'pl', 'pt', 'tr', 'vi'],
        'card.branch': ['nl', 'pt'],
        'card.default': ['id'],
        'card.edit': ['id'],
        'card.fork': ['id', 'it', 'vi'],
        'card.standard': ['de', 'fr', 'it'],
        'customizeDialog.templateLabel': ['id'],
        'dialog.frameworkLabel': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
    },
    leafCount: 183,
});

describe('Templates: the catalog badge', () => {
    it('says no "only" in Arabic, as the English "Catalog item" no longer does', () => {
        expect(rawText('ar', 'dashboard.templates.card.catalogOnly')).not.toContain('فقط');
    });
});
