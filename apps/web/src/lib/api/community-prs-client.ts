import { browserApiFetch } from './browser-api';

/** Mirrors `CommunityPrStatus` of the API (`packages/agent/src/community-pr/community-pr-status.ts`). */
export interface CommunityPrStatus {
    repository: string;
    lastCheckedAt: string | null;
    totalItemsAdded: number;
    problem: CommunityPrProblem | null;
    isApplyingOn: boolean;
}

export interface CommunityPrProblem {
    reason: 'git_connection' | 'repository_access' | 'ai_credits' | 'ai_provider' | 'unknown';
    message: string | null;
}

function communityPrsUrl(workId: string): string {
    return `/api/works/${encodeURIComponent(workId)}/community-prs`;
}

/** `null` when the status could not be read. */
export async function readCommunityPrStatus(workId: string): Promise<CommunityPrStatus | null> {
    try {
        const response = await browserApiFetch(communityPrsUrl(workId), { cache: 'no-store' });
        if (!response.ok) return null;
        return (await response.json()) as CommunityPrStatus;
    } catch {
        return null;
    }
}

/** How many items the check added, or `null` when it did not come to an end. */
export async function checkCommunityPrsNow(workId: string): Promise<number | null> {
    try {
        const response = await browserApiFetch(communityPrsUrl(workId), { method: 'POST' });
        if (!response.ok) return null;
        const { itemsAdded } = (await response.json()) as { itemsAdded: number };
        return itemsAdded;
    } catch {
        return null;
    }
}
