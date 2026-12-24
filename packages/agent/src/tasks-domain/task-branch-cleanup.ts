import type { GitFacadeService } from '../facades/git.facade';
import { protectedTaskBranchReason } from './task-isolation';

/** The provider reads the clean-up needs. */
export type TaskBranchCleanupGit = Pick<
    GitFacadeService,
    'getRepository' | 'getCommitShaForRef' | 'isAncestorCommit' | 'getPullRequest'
>;

/** One Task branch in one repository, with what the Task records about it. */
export interface TaskBranchCleanupTarget {
    owner: string;
    repo: string;
    branch: string;
    /** The branch it was cut from. `null` = the repository's default branch. */
    baseRef: string | null;
    prNumber: number | null;
    gitOptions: { userId: string; providerId: string; workId: string };
}

/**
 * What the nightly clean-up may do with a branch:
 *
 *  - `gone`: the repository is readable and has no such branch;
 *  - `finished`: every commit on it is in the base, or was in its pull request when that was merged;
 *  - `unfinished`: it holds commits found nowhere else, or the provider cannot say.
 */
export type TaskBranchCleanupState = 'gone' | 'finished' | 'unfinished';

export interface TaskBranchSweepOptions {
    staleDays: number;
    /** The most Tasks this call may look at. */
    limit?: number;
    /** When tonight's clean-up began: the answer of its first call, for the calls after it. */
    startedAt?: string;
}

export interface TaskBranchSweepSummary {
    /** Tasks with no branch left. */
    cleaned: number;
    looked: number;
    startedAt: string;
    /** False when the time of this call ran out and Tasks may be left for another one. */
    isFinished: boolean;
}

/**
 * No Task is started after this long, so that the one in hand still ends before the worker's
 * request does (45 seconds, `getInternalRequestTimeoutMs`).
 */
export const TASK_BRANCH_SWEEP_CALL_MS = 25_000;

export const TASK_BRANCH_SWEEP_LOCK_KEY = 'task-branches:sweep';
export const TASK_BRANCH_SWEEP_LOCK_TTL_MS = 90_000;
/** Only a provider that hangs reaches this. The lock then lapses and a later night takes over. */
export const TASK_BRANCH_SWEEP_LOCK_MAX_LIFETIME_MS = 5 * 60 * 1000;

/** Throws when the provider does not answer: the caller keeps the branch then. */
export async function readTaskBranchCleanupState(
    git: TaskBranchCleanupGit,
    target: TaskBranchCleanupTarget,
): Promise<TaskBranchCleanupState> {
    const { owner, repo, branch, gitOptions } = target;
    const baseRef = await resolveBaseRef(git, target);
    if (!baseRef) return 'unfinished';
    // Every commit of a base branch is "in the base", so it would always read as finished.
    if (protectedTaskBranchReason(branch, baseRef)) return 'unfinished';

    // Read before the branch: a connection that cannot see the repository gets "not found" for
    // every branch, and only a readable base tells that apart from a branch that was deleted.
    const baseSha = await git.getCommitShaForRef(owner, repo, `heads/${baseRef}`, gitOptions);
    if (!baseSha) return 'unfinished';
    const headSha = await git.getCommitShaForRef(owner, repo, `heads/${branch}`, gitOptions);
    if (!headSha) return 'gone';

    const isInBase = await git.isAncestorCommit(owner, repo, headSha, baseSha, gitOptions);
    if (isInBase) return 'finished';
    const wasMerged = await wasMergedByPullRequest(git, target, headSha);
    if (wasMerged) return 'finished';
    return 'unfinished';
}

async function resolveBaseRef(
    git: TaskBranchCleanupGit,
    target: TaskBranchCleanupTarget,
): Promise<string | null> {
    if (target.baseRef) return target.baseRef;
    const repository = await git.getRepository(target.owner, target.repo, target.gitOptions);
    return repository?.defaultBranch ?? null;
}

/**
 * A squash or rebase merge leaves none of the branch's own commits in the base, so only the pull
 * request can tell. It answers for the commits it had: one pushed after the merge is not in it.
 */
async function wasMergedByPullRequest(
    git: TaskBranchCleanupGit,
    target: TaskBranchCleanupTarget,
    headSha: string,
): Promise<boolean> {
    const { owner, repo, prNumber, gitOptions } = target;
    if (!prNumber) return false;
    const pullRequest = await git.getPullRequest(owner, repo, prNumber, gitOptions);
    if (pullRequest?.state !== 'merged') return false;
    if (!pullRequest.headSha) return false;
    if (pullRequest.headSha === headSha) return true;
    const isInPullRequest = await git.isAncestorCommit(
        owner,
        repo,
        headSha,
        pullRequest.headSha,
        gitOptions,
    );
    return isInPullRequest === true;
}
