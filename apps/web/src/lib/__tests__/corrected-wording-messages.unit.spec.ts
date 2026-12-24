import { describe, expect, it } from 'vitest';
import { localeNames, rawText, readLocaleBundle } from './locale-messages';
import { sentences } from './moving-signs';

/** Texts that named a page, a step or a thing by another word than the page itself does. */

/** The places in `groups` where the `locale` text matches `word`. */
function placesOf(locale: string, word: RegExp, groups: readonly string[]): string[] {
    return sentences(readLocaleBundle(locale))
        .filter(({ key, text }) => {
            return groups.some((group) => key.startsWith(group)) && word.test(text);
        })
        .map(({ key }) => key);
}

function lowerCase(locale: string, key: string): string {
    return rawText(locale, key).toLocaleLowerCase(locale);
}

describe('the note on managed Git storage', () => {
    it.each(localeNames())('names the setup step as the setup does in %s', (locale) => {
        const step = rawText(locale, 'onboarding.setup.steps.storage-choice');

        expect(rawText(locale, 'dashboard.gitProvider.selector.managed.description')).toContain(
            step,
        );
    });
});

describe('the choice of your own database', () => {
    /** The other languages put the name of the page in the case their sentence asks for. */
    const NAME_UNCHANGED = [
        'de',
        'en',
        'es',
        'fr',
        'he',
        'hi',
        'id',
        'it',
        'ja',
        'ko',
        'nl',
        'th',
        'vi',
        'zh',
    ];

    it.each(NAME_UNCHANGED)('sends to the Deploy page by its name in %s', (locale) => {
        const page = lowerCase(locale, 'dashboard.workDetail.tabs.deploy');

        expect(lowerCase(locale, 'onboarding.setup.choices.db.description')).toContain(page);
        expect(lowerCase(locale, 'onboarding.setup.cards.db.custom.description')).toContain(page);
    });
});

describe('the hint beside the button that rotates a trigger secret', () => {
    it.each([
        ['ar', 'القديم'],
        ['bg', 'старият'],
        ['de', 'alte'],
        ['en', 'old'],
        ['es', 'anterior'],
        ['fr', 'ancien'],
        ['he', 'הישן'],
        ['hi', 'पुराना'],
        ['id', 'yang lama'],
        ['it', 'precedente'],
        ['ja', '古い'],
        ['ko', '이전'],
        ['nl', 'oude'],
        ['pl', 'stary'],
        ['pt', 'antigo'],
        ['ru', 'старый'],
        ['th', 'เดิม'],
        ['tr', 'eski'],
        ['uk', 'старий'],
        ['vi', 'cũ'],
        ['zh', '旧'],
    ])('speaks of the old secret, as the question behind the button does, in %s', (locale, old) => {
        expect(lowerCase(locale, 'dashboard.taskTriggers.detail.rotateConfirm')).toContain(old);
        expect(lowerCase(locale, 'dashboard.taskTriggers.detail.rotateHint')).toContain(old);
    });
});

describe('a text that once translated the word Work', () => {
    it.each([
        ['ar', 'العمل'],
        ['bg', 'работа'],
        ['de', 'Werk'],
        ['es', 'trabajo'],
        ['fr', 'travail'],
        ['he', 'עבודה'],
        ['hi', 'कार्य'],
        ['id', 'karya'],
        ['it', 'lavoro'],
        ['ja', 'ワーク'],
        ['ko', '워크'],
        ['nl', 'werk'],
        ['pl', 'pracy'],
        ['pt', 'trabalho'],
        ['ru', 'работы'],
        ['tr', 'İş öğeleri'],
        ['uk', 'роботи'],
        ['vi', 'công việc'],
        ['zh', '作品'],
    ])('speaks of items alone where %s chooses the pipeline', (locale, work) => {
        expect(
            rawText(locale, 'dashboard.settings.plugins.pipelineDefault.description'),
        ).not.toContain(work);
    });

    it.each([
        'ar',
        'bg',
        'de',
        'fr',
        'he',
        'id',
        'ja',
        'ko',
        'pl',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
        'zh',
    ])('names the Work a temporary account would lose in %s', (locale) => {
        expect(rawText(locale, 'anonymousAccount.reminder.description')).toContain('Work');
    });
});

describe('one thing', () => {
    it('is a टास्क on the Hindi Tasks board and in its refusals', () => {
        const groups = ['dashboard.tasksPage.board.', 'dashboard.tasksPage.refusal.'];

        expect(placesOf('hi', /कार्य/, groups)).toEqual([]);
    });

    it('is rotated in Indonesian, and only a recording is played', () => {
        const rotated = sentences(readLocaleBundle('en'))
            .filter(({ text }) => /rotat/i.test(text))
            .map(({ key }) => key);

        expect(placesOf('id', /putar|memutar/i, rotated)).toEqual([]);
    });

    it('stands apart from the Arabic article when its name is English', () => {
        const groups = ['tabs', 'statusCard', 'config', 'generator', 'kb'];

        expect(
            placesOf(
                'ar',
                /الـ(?=[A-Za-z])/,
                groups.map((group) => `dashboard.workDetail.${group}.`),
            ),
        ).toEqual([]);
    });

    it.each([
        ['id', /kommitter/i],
        ['th', /Committer/],
        ['tr', /Committer|İşleyen/],
    ])('has one name for the author of a commit in %s', (locale, otherName) => {
        const groups = [
            'dashboard.settings.profile.committer.',
            'dashboard.workDetail.settings.committer.',
        ];

        expect(placesOf(locale, otherName, groups)).toEqual([]);
    });

    it('is a pull request from the community in Thai settings as in the Thai history', () => {
        expect(placesOf('th', /Community PR/, ['dashboard.workDetail.'])).toEqual([]);
    });
});

describe('a text that was misspelt or unfinished', () => {
    it.each([
        ['de', 'dashboard.plugins.settingsField.clusterIngressClassEmpty', /^Kein Ingress/],
        ['fr', 'dashboard.skillsPage.shelf.sortAttention', /votre intervention$/],
        ['en', 'common.footer.copyright', /<\/link> by \{owner\}\. All rights reserved\.$/],
        ['en', 'dashboard.missionDetail.spend.empty', /once budgets are set up\.$/],
        ['en', 'dashboard.taskTriggers.form.matcherHint', /^Source and Kind allow/],
        ['en', 'onboarding.profileStep.title', /\?$/],
        ['en', 'onboarding.setup.steps.profile', /\?$/],
        ['en', 'onboarding.setup.cards.storage.ever-works-git.description', /your Work repos/],
        ['en', 'onboarding.setup.cards.storage.ever-works-git.planned', /your Work repos/],
        ['en', 'onboarding.setup.cards.storage.user-github.description', /^Push Work repos/],
    ])('reads right in %s at %s', (locale, key, wording) => {
        expect(rawText(locale, key)).toMatch(wording);
    });

    it('calls the content extractor in Hebrew what the generator form calls it', () => {
        expect(
            rawText('he', 'dashboard.workDetail.schedule.page.providerCategories.contentExtractor'),
        ).toBe(rawText('he', 'dashboard.workDetail.generator.contentExtractorProvider'));
    });
});
