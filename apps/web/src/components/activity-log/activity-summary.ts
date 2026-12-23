import type { ActivityLogEntry } from '@/lib/api/activity-log';

type AccountSummaryKey =
    | 'account.signedIn'
    | 'account.signedInWith'
    | 'account.signedInFromTerminal'
    | 'account.accountCreated'
    | 'account.accountCreatedWith'
    | 'account.passwordChanged'
    | 'account.signedOutEverywhere'
    | 'account.connected'
    | 'account.disconnected'
    | 'account.signedOutElsewhere';

type ActivitySummaryTranslator = (
    key: 'generation.withChanges' | 'generation.noChanges' | AccountSummaryKey,
    values?: {
        total?: number;
        added?: number;
        changed?: number;
        provider?: string;
    },
) => string;

interface AccountSentence {
    key: AccountSummaryKey;
    /** The sign-in provider the sentence names, a brand name in every language. */
    provider?: string;
}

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
    'auth.ever_id.linked': { key: 'account.connected', provider: EVER_ID },
    'auth.ever_id.unlinked': { key: 'account.disconnected', provider: EVER_ID },
    'auth.ever_id.backchannel_logout': { key: 'account.signedOutElsewhere', provider: EVER_ID },
};

/** The providers a person signs in with, by the id the API puts after `user.login.`. */
const SIGN_IN_PROVIDER_NAMES: Record<string, string> = {
    github: 'GitHub',
    google: 'Google',
    facebook: 'Facebook',
    linkedin: 'LinkedIn',
};

const PROVIDER_SIGN_IN_PREFIX = 'user.login.';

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

function accountSentence(action: unknown): AccountSentence | null {
    if (typeof action !== 'string') {
        return null;
    }
    if (Object.hasOwn(ACCOUNT_SENTENCES, action)) {
        return ACCOUNT_SENTENCES[action];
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
    activity: Pick<ActivityLogEntry, 'actionType' | 'action' | 'status' | 'summary' | 'details'>,
    tSummary: ActivitySummaryTranslator,
): string {
    const account = accountSentence(activity.action);
    if (account) {
        return tSummary(account.key, { provider: account.provider });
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
