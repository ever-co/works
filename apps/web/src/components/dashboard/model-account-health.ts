import {
    effectiveModelAccountHealth,
    isModelAccountUsable,
    modelAccountNeedsBanner,
    type ModelAccountView,
} from '@ever-works/contracts';
import { accountInUse } from '@/components/settings/models/model-accounts.shared';

/** `stopped`: the provider refused the key or it has expired. `expires`: it still works, for now. */
export type ModelAccountProblem = 'stopped' | 'expires';

export interface ModelAccountNotice {
    problem: ModelAccountProblem;
    accounts: ModelAccountView[];
    /** The same text as long as nothing changed, so a closed notice stays closed until something does. */
    signature: string;
}

function problemOf(account: ModelAccountView, now: Date): ModelAccountProblem | null {
    if (!modelAccountNeedsBanner(account, now)) return null;
    if (isModelAccountUsable(account, now)) return 'expires';
    return 'stopped';
}

function signatureOf(accounts: readonly ModelAccountView[], now: Date): string {
    const parts = accounts.map((account) => {
        const health = effectiveModelAccountHealth(account, now);
        return [account.id, health, account.credentialExpiresAt ?? ''].join('@');
    });
    return parts.sort().join(',');
}

export function modelAccountNotice(
    problem: ModelAccountProblem,
    accounts: readonly ModelAccountView[],
    now: Date,
): ModelAccountNotice | null {
    const affected = accounts.filter((account) => problemOf(account, now) === problem);
    if (affected.length === 0) return null;
    return { problem, accounts: affected, signature: signatureOf(affected, now) };
}

/** The account the provider's calls use while `stopped` is out of service, or null. */
export function replacementOf(
    stopped: ModelAccountView,
    accounts: readonly ModelAccountView[],
    now: Date,
): ModelAccountView | null {
    const ofProvider = accounts.filter(
        (account) => account.providerPluginId === stopped.providerPluginId,
    );
    ofProvider.sort((one, other) => one.position - other.position);
    return accountInUse(ofProvider, now);
}
