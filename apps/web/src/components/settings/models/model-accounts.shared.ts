import {
    isModelAccountUsable,
    MODEL_ROUTING_LIMITS,
    type ModelAccountView,
    type ModelProviderView,
} from '@ever-works/contracts';
import type { ModelAccountRefusal } from '@/app/actions/settings/model-accounts';
import { ROUTES } from '@/lib/constants';

/** Settings → Models: the rules of the screen, without the screen. */

/** The part of the page with the accounts, for links from elsewhere. */
export const MODEL_ACCOUNTS_ANCHOR = 'model-accounts';

/** Opens the page with the dialog that adds a key for one AI provider. */
export function addModelAccountHref(providerPluginId: string): string {
    const provider = encodeURIComponent(providerPluginId);
    return `${ROUTES.DASHBOARD_SETTINGS_MODELS}?add=${provider}`;
}

export interface ProviderAccounts {
    providerPluginId: string;
    providerName: string;
    /** Null when the provider is not in the list of installed providers. */
    provider: ModelProviderView | null;
    /** In the order the accounts are used. */
    accounts: ModelAccountView[];
}

export type MoveDirection = 'up' | 'down';

const STEP: Record<MoveDirection, number> = { up: -1, down: 1 };

/** One entry per provider that has accounts, in the order the API lists them. */
export function groupAccountsByProvider(
    accounts: readonly ModelAccountView[],
    providers: readonly ModelProviderView[],
): ProviderAccounts[] {
    const groups = new Map<string, ProviderAccounts>();
    for (const account of accounts) {
        const group = groups.get(account.providerPluginId);
        if (group) {
            group.accounts.push(account);
            continue;
        }
        const provider = providers.find((one) => one.providerPluginId === account.providerPluginId);
        groups.set(account.providerPluginId, {
            providerPluginId: account.providerPluginId,
            providerName: account.providerName,
            provider: provider ?? null,
            accounts: [account],
        });
    }
    const list = [...groups.values()];
    for (const group of list) {
        group.accounts.sort((one, other) => one.position - other.position);
    }
    return list;
}

/**
 * The account the next call uses: the first one, by position, that is not out
 * of service. When the provider asked every one of them to wait, the first is
 * tried all the same, as the API does.
 */
export function accountInUse(
    accounts: readonly ModelAccountView[],
    now: Date = new Date(),
): ModelAccountView | null {
    const ready = accounts.find((account) => isUsableNow(account, now));
    const waiting = accounts.find((account) => isModelAccountUsable(account, now));
    return ready ?? waiting ?? null;
}

function isUsableNow(account: ModelAccountView, now: Date): boolean {
    if (!isModelAccountUsable(account, now)) return false;
    if (!account.cooldownUntil) return true;
    return Date.parse(account.cooldownUntil) <= now.getTime();
}

/** What the calls of a provider use once `removed` is gone. */
export type RemovalConsequence =
    { kind: 'unchanged' } | { kind: 'next'; next: ModelAccountView } | { kind: 'none' };

export function removalConsequence(
    removed: ModelAccountView,
    accounts: readonly ModelAccountView[],
    now: Date = new Date(),
): RemovalConsequence {
    const before = accountInUse(accounts, now);
    const others = accounts.filter((account) => account.id !== removed.id);
    const after = accountInUse(others, now);
    if (!after) return { kind: 'none' };
    if (before?.id !== removed.id) return { kind: 'unchanged' };
    return { kind: 'next', next: after };
}

/** The ids with one account a place higher or lower. At either end nothing moves. */
export function moveAccount(
    accounts: readonly ModelAccountView[],
    id: string,
    direction: MoveDirection,
): string[] {
    const ids = accounts.map((account) => account.id);
    const from = ids.indexOf(id);
    const to = from + STEP[direction];
    const isInside = to >= 0 && to < ids.length;
    if (from < 0 || !isInside) return ids;
    ids[from] = ids[to];
    ids[to] = id;
    return ids;
}

export type AccountLimit = 'provider' | 'workspace';

/** The limit that stops another account for this provider, or null when there is room. */
export function reachedLimit(
    accounts: readonly ModelAccountView[],
    providerPluginId: string,
): AccountLimit | null {
    if (accounts.length >= MODEL_ROUTING_LIMITS.accountsPerWorkspace) return 'workspace';
    const ofProvider = accounts.filter((account) => account.providerPluginId === providerPluginId);
    if (ofProvider.length >= MODEL_ROUTING_LIMITS.accountsPerProvider) return 'provider';
    return null;
}

export function limitCount(limit: AccountLimit): number {
    if (limit === 'workspace') return MODEL_ROUTING_LIMITS.accountsPerWorkspace;
    return MODEL_ROUTING_LIMITS.accountsPerProvider;
}

export type RefusalText =
    | 'keyRefused'
    | 'keyNotChecked'
    | 'duplicateName'
    | 'staleOrder'
    | 'accountGone'
    | 'missingKey'
    | 'providerGone'
    | 'limitWorkspace'
    | 'limitProvider';

const TEXT_OF_CODE: Record<string, RefusalText> = {
    credential_rejected: 'keyRefused',
    credential_not_checked: 'keyNotChecked',
    duplicate_label: 'duplicateName',
    stale_order: 'staleOrder',
    not_found: 'accountGone',
    invalid_credentials: 'missingKey',
    unknown_provider: 'providerGone',
    no_credential_fields: 'providerGone',
};

/** The sentence for a refusal, or null when only the API's own message says what happened. */
export function refusalText(refusal: ModelAccountRefusal): RefusalText | null {
    if (refusal.code === null) return null;
    if (refusal.code === 'limit_reached') {
        if (refusal.limitScope === 'workspace') return 'limitWorkspace';
        return 'limitProvider';
    }
    return TEXT_OF_CODE[refusal.code] ?? null;
}

/** True when the provider gave no answer about the key, so the person may save it all the same. */
export function mayBeSavedUnchecked(refusal: ModelAccountRefusal): boolean {
    return refusal.code === 'credential_not_checked';
}

/** True for a key that was saved although the provider could not check it. */
export function isUnchecked(account: ModelAccountView): boolean {
    return account.health === 'unknown';
}

/** Says on a button that is switched off why it is. */
export function readOnlyHint(canManage: boolean, text: string): string | undefined {
    if (canManage) return undefined;
    return text;
}

/** True when the screen is older than the server: the list has to be read again. */
export function isOutdatedScreen(refusal: ModelAccountRefusal): boolean {
    return refusal.code === 'stale_order' || refusal.code === 'not_found';
}
