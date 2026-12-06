// Security: server-only guard prevents this module (and the auth-cookie-forwarding
// serverFetch/serverMutation logic + internal API_URL it pulls in) from being bundled
// into client JS. Matches the convention of every other file in lib/api.
import 'server-only';
import { serverFetch, serverMutation } from './server-api';

export interface ClaimPreview {
    workName: string;
    role: string;
    expiresAt: string;
    expectedProviderUsername?: string | null;
    sourceUrl?: string | null;
}

/**
 * One repository an owner-claim considered: the API's `ClaimRepoTransferDto` (the provider's
 * error text of a failed transfer is left out of the response).
 */
export interface ClaimRepoTransfer {
    /** Account the repository lives under. */
    owner?: string;
    repo: string;
    /**
     * `kept`: the claim did not transfer it, because nothing proves it is this Work's
     * repository. It stays where it is; `reason` says why, in words meant for the claimant.
     */
    status: 'completed' | 'pending_recipient_acceptance' | 'failed' | 'kept';
    providerAcceptanceUrl?: string;
    reason?: string;
}

export interface ClaimAcceptResult {
    invitationId: string;
    workId: string;
    role: string;
    transferStatus: 'completed' | 'pending_recipient_acceptance' | 'failed' | 'not_required';
    providerAcceptanceUrl?: string;
    /** For owner-claim, one entry per repository the claim considered. */
    repoTransfers?: ClaimRepoTransfer[];
}

export const claimAPI = {
    preview: async (token: string): Promise<ClaimPreview> => {
        return serverFetch<ClaimPreview>(`/claim/preview?token=${encodeURIComponent(token)}`);
    },

    accept: async (token: string): Promise<ClaimAcceptResult> => {
        return serverMutation<ClaimAcceptResult>({
            endpoint: '/claim/accept',
            data: { token },
            method: 'POST',
            wrapInData: false,
        });
    },
};
