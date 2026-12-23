import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeNames, rawText } from './locale-messages';

/**
 * The forms that create a Work (`dashboard.workCreation`) were partly English in every translated
 * locale: the whole campaign form, most of the App form, the import steps, the kinds and their
 * descriptions. Many older texts also still said what an older English sentence said.
 */
describeAreaStrings({
    name: 'Work creation',
    root: 'dashboard.workCreation',
    /** Names and codes that read the same in every language. */
    sameInEveryLocale: [
        'app.catalog.targetManaged',
        'app.deployTargets.ever-works-apps.title',
        'app.urlPlaceholder',
        'campaign.targetValuePlaceholder',
        'import.badges.worksConfig',
        'import.urlPlaceholder',
        'manual.slugPlaceholder',
        'repo.urlPlaceholder',
    ],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'ai.examplePrompts.1.name': ['th'],
        'ai.examplePrompts.5.name': ['th'],
        'ai.slugPlaceholder': [
            'ar',
            'bg',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'app.catalog.listLabel': ['hi', 'uk'],
        'app.catalog.statusBeta': ['de', 'es', 'id', 'it', 'pl', 'pt', 'tr', 'vi'],
        'app.descriptionLabel': ['fr'],
        'app.modes.fork.title': ['de', 'es', 'fr', 'he', 'id', 'it', 'pl', 'pt', 'vi'],
        'app.nameLabel': ['de'],
        'app.slugLabel': [
            'bg',
            'de',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'nl',
            'pl',
            'pt',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'campaign.channelsPlaceholder': ['it'],
        'campaign.targetUnitPlaceholder': ['es'],
        'import.badges.awesomeReadme': ['de', 'nl', 'ru', 'th'],
        'import.chooseMode.repository': ['de', 'it', 'nl'],
        'import.chooseMode.repositoryWithItems': ['nl'],
        'import.preview.items': ['nl'],
        'import.preview.providers': ['nl'],
        'import.supportedFormats.awesomeReadme.title': ['de', 'nl', 'ru', 'th'],
        'kinds.app': ['de', 'es', 'it', 'nl'],
        'kinds.blog': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'],
        'kinds.directory': ['it', 'nl'],
        'kinds.repo': ['de', 'it', 'nl'],
        'kinds.website': ['de', 'nl'],
        'manual.descriptionLabel': ['fr'],
        'manual.organizationNamePlaceholder': [
            'ar',
            'bg',
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
        'manual.slugLabel': ['zh'],
        'repo.descriptionLabel': ['fr'],
    },
    leafCount: 446,
});

/**
 * The New page and the creation form describe a repository Work with the same English text, so each
 * language shows the same text in both places.
 */
describe('Work creation: the repository Work', () => {
    it.each(localeNames())('reads as the New page chip does in %s', (locale) => {
        const kind = rawText(locale, 'dashboard.workCreation.kindDescriptions.repo');
        const chip = rawText(locale, 'dashboard.newPage.chipDescriptions.repo');

        expect(kind).toBe(chip);
    });
});
