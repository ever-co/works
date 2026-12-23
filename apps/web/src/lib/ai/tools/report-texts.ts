import { createTranslator, type Locale, type Messages } from 'next-intl';
import { formatPeriodMonth } from '@/lib/api/credits.shared';
import { ACTIVITY_TYPE_KEYS } from '@/lib/activity-types';
import { SKILL_CARD_STATE_TITLE_KEYS } from '@/lib/skill-readiness';
import { formatMoney } from '@/lib/utils/money';
import { percentText } from '@/lib/utils/number-text';
import { isInstant, labelize, money } from './reports-aggregate';

/**
 * The words of the report cards in one language. A report counts what the API stored, so
 * a card shows codes (`in_progress`, `git-provider`) unless they are looked up here.
 */

type ReportMessages = Messages['dashboard']['aiChat']['reports'];

/** What a report counts. */
export type ReportSubject = keyof ReportMessages['what'];
export type ReportLabel = keyof ReportMessages['labels'];
export type ReportProblem = keyof ReportMessages['errors'];
type FixedHow = Exclude<keyof ReportMessages['how'], 'byField'>;

/** Fields people group by most. Any other field keeps its own name inside "by {field}". */
const HOW_BY_FIELD: Record<string, FixedHow> = {
    status: 'byStatus',
    state: 'byStatus',
    registrationStatus: 'byStatus',
    cardState: 'byStatus',
    priority: 'byPriority',
    type: 'byType',
    actionType: 'byType',
    sourceType: 'byType',
    category: 'byCategory',
    scope: 'byScope',
    ownerType: 'byScope',
    aiProviderId: 'byAiProvider',
    modelId: 'byModel',
    direction: 'byDirection',
    role: 'byRole',
    class: 'byClass',
    verified: 'byVerification',
    enabled: 'byEnabled',
    isRead: 'byRead',
    domainType: 'byDomainType',
    deployProvider: 'byDeployProvider',
    websiteTemplateId: 'byTemplate',
    tags: 'byTag',
    plugin: 'byPlugin',
    pluginId: 'byPlugin',
};

/** Fields that hold a name somebody typed: a category called "draft" is not a status. */
const TYPED_NAMES = new Set(['items.category', 'comparisons.category', 'catalogSkills.tags']);

/** Fields that are left empty to take the default of the workspace. */
const EMPTY_MEANS_DEFAULT = new Set([
    'agents.aiProviderId',
    'agents.modelId',
    'works.websiteTemplateId',
]);

/** Fields whose states are stored in capitals: `READY`, `ROLLED_BACK`. */
const STORED_IN_CAPITALS = new Set(['deployments.state']);

const CODE = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

type Words = Readonly<Record<string, string>>;

/** The words of a page under the codes the API stores. */
function withCodes(keys: Words, words: Words): Words {
    const known = Object.entries(keys).filter(([, key]) => Object.hasOwn(words, key));
    return Object.fromEntries(known.map(([code, key]) => [code, words[key]]));
}

/** Pages that already name these values, so a card says the same word as the page. */
function wordsOfPages(messages: Messages): Record<string, Words> {
    const { dashboard } = messages;
    const scope = dashboard.agentsPreview.scope;
    const direction = messages['notifications-v2'].emails.directions;
    const agent = dashboard.agentsPage.card;
    return {
        'tasks.status': dashboard.tasksPage.status,
        'ideas.status': dashboard.ideasPage.filters,
        'activity.status': dashboard.activity.kanban.columns,
        'kbDocuments.status': dashboard.workDetail.kb.status,
        'kbDocuments.class': dashboard.workDetail.kb.classes,
        'members.role': dashboard.workDetail.role,
        'plugins.category': dashboard.settings.pluginCategories,
        'works.domainType': dashboard.aiChat.reports.domainTypes,
        'works.websiteTemplateId': { custom: dashboard.templates.filters.custom },
        'agents.scope': scope,
        'agents.status': {
            draft: agent.statusDraft,
            active: agent.statusActive,
            paused: agent.statusPaused,
            running: agent.statusRunning,
            error: agent.statusError,
            archived: agent.statusArchived,
        },
        'skills.ownerType': scope,
        'skills.cardState': {
            ...withCodes(SKILL_CARD_STATE_TITLE_KEYS, dashboard.skillsPage.readiness),
            // The page counts the missing requirements in its title.
            missing_requirements: dashboard.aiChat.reports.values.missing_requirements,
        },
        'tasks.scope': scope,
        'activity.actionType': withCodes(ACTIVITY_TYPE_KEYS, dashboard.activity.filters.types),
        'templates.sourceType': {
            built_in: dashboard.templates.filters.builtIn,
            custom: dashboard.templates.filters.custom,
        },
        'notifications.category': {
            ai_credits: dashboard.settings.billing.credits.title,
            subscription: dashboard.workDetail.schedule.card.billing.subscription,
            generation: dashboard.activity.filters.types.generation,
            security: dashboard.settings.tabs.security,
            agent: dashboard.aiChat.reports.what.agents,
            task: dashboard.aiChat.reports.what.tasks,
            digest: dashboard.settings.tabs.digest,
        },
        'emailAddresses.direction': direction,
        'emailMessages.direction': direction,
        'emailMessages.status': dashboard.agentsPage.email.drafts.status,
    };
}

/** Some lists store the American spelling of the same state. */
function sameSpelling(code: string): string {
    if (code === 'canceled') return 'cancelled';
    return code;
}

function wordIn(words: Words | undefined, code: string): string | undefined {
    const known = words !== undefined && Object.hasOwn(words, code);
    return known ? words[code] : undefined;
}

export function createReportTexts(locale: Locale, messages: Messages) {
    const t = createTranslator({ locale, messages, namespace: 'dashboard.aiChat.reports' });
    const pages = wordsOfPages(messages);
    const { values } = messages.dashboard.aiChat.reports;
    const defaultWord = messages.dashboard.workDetail.generator.default;

    const title = (subject: ReportSubject, howText: string) =>
        t('title', { what: t(`what.${subject}`), how: howText });

    const groupedBy = (field: string) => {
        if (Object.hasOwn(HOW_BY_FIELD, field)) return t(`how.${HOW_BY_FIELD[field]}`);
        return t('how.byField', { field: labelize(field) });
    };

    // The API counts a period in UTC days.
    const days = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

    return {
        title: (subject: ReportSubject, key: FixedHow) => title(subject, t(`how.${key}`)),
        titleBy: (subject: ReportSubject, field: string) => title(subject, groupedBy(field)),
        usageOverview: t('usageOverview'),
        accountSpend: t('accountSpend'),
        subject: (subject: ReportSubject) => t(`what.${subject}`),
        label: (label: ReportLabel) => t(`labels.${label}`),
        problem: (problem: ReportProblem) => t(`errors.${problem}`),
        items: (count: number) => t('items', { count }),
        runs: (count: number) => t('runs', { count }),
        itemsBy: (count: number, field: string) => t('grouped', { count, how: groupedBy(field) }),
        untitled: t('untitled'),
        month(periodStart: string | undefined): string {
            if (!periodStart) return '—';
            return formatPeriodMonth(periodStart, locale);
        },
        /** Without a currency the API means US dollars. */
        amount: (cents: unknown, currency = 'usd') => formatMoney(money(cents), currency, locale),
        percent: (value: number) => percentText(value, locale, 0),
        day: (instant: string) => days.format(new Date(instant)),
        /** A period ends with the first moment of the next one, so its last day is the one before. */
        lastDayBefore: (instant: string) => days.format(new Date(Date.parse(instant) - 1)),
        priority: (value: unknown) => t('priority', { priority: labelize(value) }),

        /** The word for a stored value, or the value itself, made readable, when no word is known. */
        value(subject: ReportSubject, field: string, raw: unknown): string {
            const place = `${subject}.${field}`;
            const isEmpty = raw === undefined || raw === null || raw === '';
            if (isEmpty && EMPTY_MEANS_DEFAULT.has(place)) return defaultWord;
            if (isEmpty) return values.unknown;
            if (isInstant(raw)) return days.format(new Date(raw));
            const sent = String(raw);
            const stored = STORED_IN_CAPITALS.has(place) ? sent.toLowerCase() : sent;
            const isTypedName = TYPED_NAMES.has(place) || !CODE.test(stored);
            if (isTypedName) return labelize(stored);
            const code = sameSpelling(stored);
            const word = wordIn(pages[place], code) ?? wordIn(values, code.replaceAll('-', '_'));
            return word ?? labelize(stored);
        },
    };
}

export type ReportTexts = ReturnType<typeof createReportTexts>;
