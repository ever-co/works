import type { Work } from '../entities/work.entity';
import { classifyGenerationError } from '../services/utils/error-classification.utils';
import { redactErrorText } from '../utils/error-text-redaction';

export const NO_WRITE_ACCESS_MESSAGE = 'No write access to the repository of the pull requests';

export type CommunityPrProblemReason =
    'git_connection' | 'repository_access' | 'ai_credits' | 'ai_provider' | 'unknown';

export interface CommunityPrProblem {
    reason: CommunityPrProblemReason;
    /** The text of the error, only when no reason above explains it. */
    message: string | null;
}

/** What the owner of a Work can know about its community pull requests. */
export interface CommunityPrStatus {
    /** `owner/name` of the repository whose pull requests are read. */
    repository: string;
    lastCheckedAt: string | null;
    totalItemsAdded: number;
    problem: CommunityPrProblem | null;
    /** Off by default: this installation then reads pull requests and adds nothing. */
    isApplyingOn: boolean;
}

const GIT_CONNECTION_MESSAGE = /no connected account|no git provider|bad credentials/i;

/** GitHub starts its answer with these words; a model that does not exist is "not found" later on. */
const REPOSITORY_ACCESS_MESSAGE = /^not found\b|^resource not accessible|must have .* access/i;

function reasonOf(message: string): CommunityPrProblemReason {
    if (message === NO_WRITE_ACCESS_MESSAGE) return 'repository_access';
    if (GIT_CONNECTION_MESSAGE.test(message)) return 'git_connection';
    if (REPOSITORY_ACCESS_MESSAGE.test(message)) return 'repository_access';

    switch (classifyGenerationError(message).type) {
        case 'git_auth':
            return 'git_connection';
        case 'ai_credits':
        // The sentence for used-up credits also says "or takes no more requests for now".
        case 'ai_busy':
            return 'ai_credits';
        case 'ai_provider':
            return 'ai_provider';
        default:
            return 'unknown';
    }
}

function problemOf(lastError: string | null | undefined): CommunityPrProblem | null {
    if (!lastError) return null;
    const reason = reasonOf(lastError);
    if (reason !== 'unknown') return { reason, message: null };
    // An error saved by an older version may still hold a key.
    return { reason, message: classifyGenerationError(redactErrorText(lastError)).message };
}

export function communityPrStatus(work: Work, isApplyingOn: boolean): CommunityPrStatus {
    const state = work.communityPrState;
    return {
        repository: `${work.getRepoOwner('work')}/${work.getMainRepo()}`,
        // States from before `lastCheckedAt` only know when a pull request was last handled.
        lastCheckedAt: state?.lastCheckedAt ?? state?.lastProcessedAt ?? null,
        totalItemsAdded: state?.totalItemsAdded ?? 0,
        problem: problemOf(state?.lastError),
        isApplyingOn,
    };
}
