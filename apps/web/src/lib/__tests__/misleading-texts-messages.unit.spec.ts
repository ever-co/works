import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/**
 * Texts that were translated, but told the reader something else than the English text does.
 * Each row: the language, the text, the words that were wrong, and what a reader understood.
 */
const WRONG_WORDS: [locale: string, key: string, wrong: RegExp, understood: string][] = [
    [
        'ja',
        'dashboard.workDetail.schedule.card.empty.description',
        /解除/,
        'a run ends the schedule',
    ],
    ['ja', 'dashboard.workDetail.schedule.card.fields.billingHelp', /解除/, 'a plan ends the runs'],
    ['ko', 'dashboard.workDetail.schedule.card.fields.billingHelp', /해제/, 'a plan ends the runs'],
    [
        'de',
        'dashboard.workDetail.members.confirmRemove.description',
        /Sie verlieren/,
        'you lose access',
    ],
    [
        'de',
        'dashboard.workDetail.members.invite.modes.direct.description',
        /Sie erhalten/,
        'you get the role',
    ],
    ['it', 'dashboard.workDetail.generator.methodRecreate', /ricaric/i, 'reload'],
    ['it', 'dashboard.workDetail.generator.recreateConfirmDescription', /ricaric/i, 'reload'],
    ['it', 'dashboard.workDetail.generator.confirmRecreate', /ricaric/i, 'reload'],
    ['it', 'dashboard.workDetail.generator.recreateInlineTitle', /ricaric/i, 'reload'],
    ['it', 'dashboard.templates.subtitle', /predefinit/i, 'the default template'],
    ['it', 'dashboard.templates.stats.builtInLabel', /predefinit/i, 'the default template'],
    ['it', 'dashboard.templates.filters.builtIn', /predefinit/i, 'the default template'],
    ['it', 'dashboard.templates.card.builtIn', /predefinit/i, 'the default template'],
    ['it', 'dashboard.templates.hero.catalogHint', /modello predefinito/i, 'the default template'],
    ['it', 'dashboard.templates.syncDialog.description', /predefinit/i, 'the default template'],
    ['es', 'dashboard.budgets.overviewOverageSuffix', /sobrecarga/i, 'an overload is allowed'],
    [
        'es',
        'dashboard.workDetail.settings.budgets.globalCap.allowOverageLabel',
        /sobrecarga/i,
        'allow an overload',
    ],
    [
        'es',
        'dashboard.workDetail.settings.budgets.globalCap.overageSuffix',
        /sobrecarga/i,
        'an overload is allowed',
    ],
    [
        'es',
        'dashboard.workDetail.settings.budgets.pluginCaps.allowOverageLabel',
        /sobrecarga/i,
        'allow an overload',
    ],
    [
        'es',
        'dashboard.workDetail.settings.budgets.pluginCaps.overageSuffix',
        /sobrecarga/i,
        'an overload is allowed',
    ],
    [
        'fr',
        'dashboard.tasksPage.detail.uploading',
        /téléchargement/i,
        'the file is being downloaded',
    ],
    [
        'pl',
        'dashboard.settings.everPlatform.connection.whatIsSent',
        /żadna nazwa/,
        'the name of no thing is sent',
    ],
    ['bg', 'dashboard.settings.githubApp.noRepositories', /съществуващи/, 'no repositories exist'],
    [
        'pt',
        'dashboard.workDetail.items.import.confirm.commitNote',
        /será aberto\.$/,
        'a pull request on top of the commit',
    ],
    [
        'pt',
        'dashboard.workDetail.schedule.card.billing.usage',
        /uso por execução/i,
        'a use for each run',
    ],
    [
        'pt',
        'dashboard.workDetail.schedule.card.fields.billingHelp',
        /uso por execução/i,
        'a use for each run',
    ],
    [
        'pt',
        'dashboard.workDetail.schedule.card.usageRequired',
        /uso por execução/i,
        'a use for each run',
    ],
    [
        'ru',
        'dashboard.workDetail.deploy.form.websiteTemplate.redeployDescription',
        /^Каждое/,
        'it happens in any case',
    ],
    [
        'uk',
        'dashboard.workDetail.deploy.form.websiteTemplate.redeployDescription',
        /^Кожне/,
        'it happens in any case',
    ],
    ['th', 'dashboard.computer.profile.resetBody', /และไฟล์บนเครื่อง/, 'all files on the computer go'],
    ['he', 'dashboard.adminUsage.description', /משותפת/, 'only the spend people share'],
    [
        'he',
        'dashboard.workDetail.members.invite.modes.link.description',
        /לבקש בעלות/,
        'they ask to become the owner',
    ],
    [
        'tr',
        'dashboard.workDetail.members.invite.modes.link.description',
        /talebinde/,
        'they ask to become the owner',
    ],
    [
        'he',
        'dashboard.workDetail.generator.recreateInlineDescription',
        /ומשחזר/,
        'the deleted items come back',
    ],
    [
        'tr',
        'dashboard.workDetail.members.roleDescriptions.manager',
        /ancak silemez/,
        'a manager cannot remove members',
    ],
    [
        'tr',
        'dashboard.workDetail.settings.workSi.comparison.removeHint',
        /işareti kaldırılmış/,
        'only entries you untick go',
    ],
    ['zh', 'dashboard.workDetail.schedule.card.fields.cadenceHelp', /计划/, 'the current schedule'],
    ['zh', 'dashboard.workDetail.schedule.card.cadenceAllowed', /计划/, 'the schedule allows it'],
    [
        'zh',
        'organizations.settings.members.errors.seat_limit_reached',
        /代理/,
        'a proxy takes a seat',
    ],
];

function localesIn(rows: [locale: string, ...unknown[]][]): string[] {
    return [...new Set(rows.map(([locale]) => locale))];
}

describe.each(localesIn(WRONG_WORDS))('a text in %s that said something else', (locale) => {
    const texts = new Map(textsOf(locale));
    const rows = WRONG_WORDS.filter((row) => row[0] === locale);

    it.each(rows)('%s: %s no longer has %s (%s)', (_locale, key, wrong) => {
        expect(texts.get(key)).not.toMatch(wrong);
    });
});

/** A sentence that tells the reader which button to press, and the button. */
const BUTTONS_NAMED: [locale: string, sentence: string, button: string][] = [
    ...['hi', 'id', 'uk'].map((locale): [string, string, string] => [
        locale,
        'dashboard.workDetail.items.addModal.sourceUrlHelp',
        'dashboard.workDetail.items.addModal.extract',
    ]),
    [
        'bg',
        'dashboard.workCreation.app.autoProvisionHelp',
        'dashboard.workDetail.appProvisioning.actions.provision',
    ],
    ['tr', 'dashboard.missionsPage.newPage.chatUnavailable', 'dashboard.missionsPage.newPage.link'],
];

describe.each(localesIn(BUTTONS_NAMED))('a sentence in %s that names a button', (locale) => {
    const texts = new Map(textsOf(locale));
    const rows = BUTTONS_NAMED.filter((row) => row[0] === locale);

    it.each(rows)('%s: %s calls it what the button says', (_locale, sentence, button) => {
        expect(texts.get(sentence)).toContain(texts.get(button));
    });
});
