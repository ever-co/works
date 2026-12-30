import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages } from './locale-messages';

interface RawTexts {
    raw: (key: string) => string;
}

interface SharedWord {
    /** The text, from the root of the bundle. */
    key: string;
    /** For each locale checked, the word the text must use. */
    words: Readonly<Record<string, string>>;
}

const UKRAINIAN_PROJECT_TEXTS = [
    'dashboard.settings.environments.fields.availableInAllProjects',
    'dashboard.settings.jobRuntime.trigger.banner.byo',
    'dashboard.settings.jobRuntime.trigger.banner.inherit',
    'dashboard.settings.jobRuntime.trigger.banner.override',
    'dashboard.settings.jobRuntime.trigger.fields.projectRefHelper',
    'dashboard.settings.jobRuntime.trigger.fields.projectRefLabel',
    'dashboard.settings.jobRuntime.trigger.fields.secretKeyHelper',
    'dashboard.settings.jobRuntime.trigger.fields.secretKeyLabel',
];

const BILLING_PAGE_TEXTS = [
    'dashboard.settings.billing.refusals.paidPlan',
    'dashboard.settings.billing.refusals.noBillingAccount',
];

/**
 * A text that names something the app shows elsewhere (a page of the menu, a section, a field, a
 * filter) uses the word shown there, so people recognise what it points to.
 */
const SHARED_WORDS: readonly SharedWord[] = [
    // The menu calls the page Goals.
    { key: 'dashboard.settings.everGauzy.subtitle', words: { ja: 'ゴール', pt: 'objetivos' } },
    { key: 'dashboard.settings.digest.subtitle', words: { id: 'sasaran' } },
    // The agent turns a build request into a plan that waits for approval; it no longer runs it.
    {
        key: 'dashboard.settings.workAgent.sections.queue.description',
        words: { ar: 'خطة', bg: 'план', de: 'Plan', es: 'plan', fr: 'plan', he: 'תוכנית' },
    },
    // The plan stays inside the limits of the Guardrails section.
    {
        key: 'dashboard.settings.workAgent.sections.queue.description',
        words: {
            ar: 'حواجز السلامة',
            bg: 'ограничения',
            de: 'Guardrails',
            es: 'limitaciones',
            fr: 'barrières de sécurité',
            he: 'מגבלות',
        },
    },
    // Ukrainian spells проєкт since its 2019 spelling rules, as the rest of the bundle does.
    ...UKRAINIAN_PROJECT_TEXTS.map((key) => ({ key, words: { uk: 'проєкт' } })),
    // The help under the Email field names it as the field's label does.
    {
        key: 'dashboard.settings.profile.fields.emailHelperText',
        words: { fr: 'e-mail', ru: 'электронную почту' },
    },
    // The menu calls the page Inbox.
    { key: 'dashboard.tasksPage.detail.runControls.answerInInbox', words: { th: 'กล่องจดหมายเข้า' } },
    { key: 'dashboard.tasksPage.detail.runControls.fleetLiveHint', words: { th: 'กล่องจดหมายเข้า' } },
    // The menu calls the page Agents, and these languages have a plural of their own for it.
    {
        key: 'fleet.overview.needsALook.messages.agentNotReady',
        words: { de: 'Agenten', nl: 'agenten' },
    },
    { key: 'dashboard.workDetail.settings.appSpec.sections.agents', words: { de: 'Agenten' } },
    // The page these reasons appear on is called Billing.
    ...BILLING_PAGE_TEXTS.map((key) => ({
        key,
        words: { pt: 'cobrança', tr: 'faturalama', zh: '账单' },
    })),
    // The Ideas filter calls the state Pending.
    {
        key: 'dashboard.missionDetail.clone.description',
        words: { ar: 'قيد الانتظار', he: 'ממתינות', id: 'tertunda' },
    },
];

const CASES = SHARED_WORDS.flatMap(({ key, words }) =>
    Object.entries(words).map(([locale, word]) => ({ key, locale, word })),
);

function rawText(locale: string, key: string): string {
    const translator = createTranslator({ locale, messages: localeMessages(locale) });
    const texts = translator as unknown as RawTexts;
    return texts.raw(key);
}

describe('shared words', () => {
    it.each(CASES)('$key uses "$word" in $locale', ({ key, locale, word }) => {
        const text = rawText(locale, key).toLowerCase();

        expect(text).toContain(word.toLowerCase());
    });
});
