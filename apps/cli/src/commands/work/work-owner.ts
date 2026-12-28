import { getApiService, type GitProviderConnectionInfo } from '../../services/api.service';
import { CommandRefusal } from '../../utils/script-command';
import type { GitProviderState } from './work-providers';

/**
 * Reconcile owner/organization fields against the git connection info.
 * Ported from web: apps/web/src/app/actions/dashboard/works.ts
 */
export function checkOrganization(
    connectionInfo: GitProviderConnectionInfo | null,
    data: { owner?: string; organization?: boolean },
): { organization: boolean; owner: string | undefined } {
    if (!connectionInfo?.connected) {
        return {
            organization: data.organization || false,
            owner: data.owner || undefined,
        };
    }

    const username = connectionInfo.username;

    if (!data.organization) {
        return { organization: false, owner: username || undefined };
    }

    const owner = data.owner?.trim();
    // An address can hold the login in other letters than the account does.
    const isOwnAccount = owner?.toLowerCase() === username?.toLowerCase();

    if (owner && username && !isOwnAccount) {
        return { organization: true, owner: owner || undefined };
    }

    return { organization: false, owner: username || undefined };
}

/** The organizations of the connected account, or null when the provider did not tell. */
export async function loadOrganizations(gitProvider: GitProviderState): Promise<string[] | null> {
    try {
        const answer = await getApiService().getGitProviderOrganizations(gitProvider.id);
        if (!answer.success) {
            return null;
        }
        return (answer.organizations ?? []).map((organization) => organization.login);
    } catch {
        return null;
    }
}

/** The owner named on the command line; empty for the account itself, like in the question. */
export function readOwner(
    owner: string,
    gitProvider: GitProviderState,
    organizations: string[] | null,
): string {
    const wanted = owner.toLowerCase();
    if (wanted === gitProvider.username?.toLowerCase()) {
        return '';
    }
    if (!organizations) {
        return owner;
    }
    const match = organizations.find((organization) => organization.toLowerCase() === wanted);
    if (match) {
        return match;
    }
    const known = [gitProvider.username, ...organizations].filter(Boolean).join(', ');
    throw new CommandRefusal(
        'invalid',
        `--owner: your ${gitProvider.name} account has no organization "${owner}". Use one of: ${known}.`,
        { option: '--owner' },
    );
}
