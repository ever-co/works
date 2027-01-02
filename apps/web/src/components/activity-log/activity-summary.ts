import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { knowledgeActivitySentence, type KnowledgeSummaryKey } from './knowledge-activity-text';
import { schedulesActivitySentence, type SchedulesSummaryKey } from './schedules-activity-text';

type AccountSummaryKey =
    | 'account.signedIn'
    | 'account.signedInWith'
    | 'account.signedInFromTerminal'
    | 'account.accountCreated'
    | 'account.accountCreatedWith'
    | 'account.passwordChanged'
    | 'account.signedOutEverywhere'
    | 'account.signedOutOtherDevices'
    | 'account.signedOutOneDevice'
    | 'account.connected'
    | 'account.disconnected'
    | 'account.signedOutElsewhere'
    | 'account.signedInWithEmail'
    | 'account.temporaryAccountCreated'
    | 'account.accountSaved'
    | 'account.accountSavedWith'
    | 'account.signInRefused'
    | 'account.appReadAppWorks'
    | 'account.providerSettingsChanged';

type ActivitySummaryTranslator = (
    key:
        | 'generation.withChanges'
        | 'generation.noChanges'
        | AccountSummaryKey
        | KnowledgeSummaryKey
        | SchedulesSummaryKey,
    values?: {
        total?: number;
        added?: number;
        changed?: number;
        provider?: string;
        app?: string;
        title?: string;
        from?: string;
        to?: string;
        count?: number;
        agent?: string;
        restored?: number;
    },
) => string;

interface AccountSentence {
    key: AccountSummaryKey;
    /** The sign-in provider the sentence names, a brand name in every language. */
    provider?: string;
    /** The app the sentence names, as its maker calls it. */
    app?: string;
}

type AccountRow = Pick<ActivityLogEntry, 'action' | 'summary' | 'metadata'>;

const EVER_ID = 'Ever ID';

/**
 * Account rows by the action the API stores. Their summaries are fixed English sentences that
 * say nothing beyond the action, so the sentence in the page language replaces them whole.
 */
const ACCOUNT_SENTENCES: Record<string, AccountSentence> = {
    'user.login': { key: 'account.signedIn' },
    'user.login.ever-id': { key: 'account.signedInWith', provider: EVER_ID },
    'user.login.ever-id.device': { key: 'account.signedInFromTerminal', provider: EVER_ID },
    'user.signup': { key: 'account.accountCreated' },
    'user.signup.ever-id': { key: 'account.accountCreatedWith', provider: EVER_ID },
    'user.password_changed': { key: 'account.passwordChanged' },
    'user.logout_all': { key: 'account.signedOutEverywhere' },
    'user.logout_others': { key: 'account.signedOutOtherDevices' },
    'user.logout_device': { key: 'account.signedOutOneDevice' },
    'auth.ever_id.linked': { key: 'account.connected', provider: EVER_ID },
    'auth.ever_id.unlinked': { key: 'account.disconnected', provider: EVER_ID },
    'auth.ever_id.backchannel_logout': { key: 'account.signedOutElsewhere', provider: EVER_ID },
    'user.anonymous_created': { key: 'account.temporaryAccountCreated' },
    'auth.ever_id.sign_in_refused': { key: 'account.signInRefused', provider: EVER_ID },
    'auth.ever_id.config_changed': { key: 'account.providerSettingsChanged', provider: EVER_ID },
};

/** The providers a person signs in with, by the id the API puts after `user.login.`. */
const SIGN_IN_PROVIDER_NAMES: Record<string, string> = {
    github: 'GitHub',
    google: 'Google',
    facebook: 'Facebook',
    linkedin: 'LinkedIn',
};

/** The providers an account is confirmed or saved with, by the id the API stores for them. */
const ACCOUNT_PROVIDER_NAMES: Record<string, string> = {
    ...SIGN_IN_PROVIDER_NAMES,
    'ever-id': EVER_ID,
};

/** The ids the API stores for an account that signs in with its email and password. */
const EMAIL_PROVIDER_IDS = new Set(['local', 'email']);

const PROVIDER_SIGN_IN_PREFIX = 'user.login.';

/** A confirmed account's row names its provider only in its summary, `Signed in via <id>`. */
const CONFIRMED_SIGN_IN_PREFIX = 'Signed in via ';

function providerSignIn(action: string): AccountSentence | null {
    if (!action.startsWith(PROVIDER_SIGN_IN_PREFIX)) {
        return null;
    }
    const providerId = action.slice(PROVIDER_SIGN_IN_PREFIX.length);
    if (!Object.hasOwn(SIGN_IN_PROVIDER_NAMES, providerId)) {
        return null;
    }
    return { key: 'account.signedInWith', provider: SIGN_IN_PROVIDER_NAMES[providerId] };
}

function providerSentence(key: AccountSummaryKey, providerId: string): AccountSentence | null {
    if (!Object.hasOwn(ACCOUNT_PROVIDER_NAMES, providerId)) {
        return null;
    }
    return { key, provider: ACCOUNT_PROVIDER_NAMES[providerId] };
}

function confirmedSignIn(row: AccountRow): AccountSentence | null {
    const summary: unknown = row.summary;
    if (typeof summary !== 'string') {
        return null;
    }
    if (!summary.startsWith(CONFIRMED_SIGN_IN_PREFIX)) {
        return null;
    }
    const providerId = summary.slice(CONFIRMED_SIGN_IN_PREFIX.length);
    if (EMAIL_PROVIDER_IDS.has(providerId)) {
        return { key: 'account.signedInWithEmail' };
    }
    return providerSentence('account.signedInWith', providerId);
}

function savedAccount(row: AccountRow): AccountSentence | null {
    const providerId: unknown = row.metadata?.provider;
    if (providerId === undefined) {
        return { key: 'account.accountSaved' };
    }
    if (typeof providerId !== 'string') {
        return null;
    }
    return providerSentence('account.accountSavedWith', providerId);
}

function appRead(row: AccountRow): AccountSentence | null {
    const app: unknown = row.metadata?.clientName;
    if (typeof app !== 'string') {
        return null;
    }
    const named = app.trim().length > 0;
    if (!named) {
        return null;
    }
    return { key: 'account.appReadAppWorks', app };
}

/** Account rows whose sentence needs a name the row stores beside its action. */
const ROW_ACCOUNT_SENTENCES: Record<string, (row: AccountRow) => AccountSentence | null> = {
    'user.confirmed': confirmedSignIn,
    'user.account_claimed': savedAccount,
    'auth.ever_id.delegated_read': appRead,
};

function accountSentence(row: AccountRow): AccountSentence | null {
    const action: unknown = row.action;
    if (typeof action !== 'string') {
        return null;
    }
    if (Object.hasOwn(ACCOUNT_SENTENCES, action)) {
        return ACCOUNT_SENTENCES[action];
    }
    if (Object.hasOwn(ROW_ACCOUNT_SENTENCES, action)) {
        return ROW_ACCOUNT_SENTENCES[action](row);
    }
    return providerSignIn(action);
}

type GenerationCounts = {
    newItemsCount?: number | null;
    updatedItemsCount?: number | null;
    totalItemsCount?: number | null;
    itemsCount?: number | null;
};

function readGenerationCounts(details?: Record<string, unknown>): GenerationCounts {
    return {
        newItemsCount:
            typeof details?.newItemsCount === 'number' ? details.newItemsCount : undefined,
        updatedItemsCount:
            typeof details?.updatedItemsCount === 'number' ? details.updatedItemsCount : undefined,
        totalItemsCount:
            typeof details?.totalItemsCount === 'number' ? details.totalItemsCount : undefined,
        itemsCount: typeof details?.itemsCount === 'number' ? details.itemsCount : undefined,
    };
}

function hasGenerationCountData(counts: GenerationCounts): boolean {
    return (
        counts.newItemsCount !== undefined ||
        counts.updatedItemsCount !== undefined ||
        counts.totalItemsCount !== undefined ||
        counts.itemsCount !== undefined
    );
}

export function formatActivitySummary(
    activity: Pick<
        ActivityLogEntry,
        'actionType' | 'action' | 'status' | 'summary' | 'details' | 'metadata'
    >,
    tSummary: ActivitySummaryTranslator,
): string {
    const account = accountSentence(activity);
    if (account) {
        return tSummary(account.key, { provider: account.provider, app: account.app });
    }

    const knowledge = knowledgeActivitySentence(activity);
    if (knowledge) {
        return tSummary(knowledge.key, {
            title: knowledge.title,
            from: knowledge.from,
            to: knowledge.to,
            count: knowledge.count,
        });
    }

    const schedules = schedulesActivitySentence(activity);
    if (schedules) {
        const { key, ...values } = schedules;
        return tSummary(key, values);
    }

    if (activity.actionType === 'generation' && activity.status === 'completed') {
        const counts = readGenerationCounts(activity.details);

        if (hasGenerationCountData(counts)) {
            const added = counts.newItemsCount ?? 0;
            const changed = counts.updatedItemsCount ?? 0;
            const total = counts.totalItemsCount ?? counts.itemsCount ?? 0;

            if (added === 0 && changed === 0) {
                return tSummary('generation.noChanges', { total });
            }

            return tSummary('generation.withChanges', {
                added,
                changed,
                total,
            });
        }
    }

    return activity.summary;
}
