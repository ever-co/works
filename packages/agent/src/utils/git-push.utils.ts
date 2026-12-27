import { Logger } from '@nestjs/common';
import type { GitCommitter } from '@ever-works/plugin';
import type { GitFacadeOptions, GitFacadeService } from '../facades/git.facade';
import { getErrorMessage } from './error.util';

const logger = new Logger('GitPush');

/** Pushes of one change in all, when the one before was refused in a way a pull may mend. */
const PUSH_ATTEMPTS = 2;

/** Was this push refused because the remote has commits the checkout does not (somebody pushed first)? */
export function isNonFastForwardPushError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return (
        message.includes('not a simple fast-forward') ||
        message.includes('non-fast-forward') ||
        message.includes('fetch first')
    );
}

/**
 * Can one more push after a pull get through this refusal? It can when somebody pushed first, and
 * when the server did not update the branch because it moved while the push was on its way ("One
 * or more branches were not updated: refs/heads/main: incorrect old value provided"). A refusal a
 * pull cannot mend, such as a protected branch, is refused the same way once more.
 */
export function canPushAgainAfterPull(error: unknown): boolean {
    if (isNonFastForwardPushError(error)) {
        return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('One or more branches were not updated');
}

type BranchReadingFacade = Pick<GitFacadeService, 'getCurrentBranch' | 'resolveRef'>;

/**
 * Whether the checkout's branch holds a commit its remote does not. A push that failed leaves its
 * commit in the checkout, so the next run finds the files already written and must still send
 * that commit.
 */
export async function hasUnsentCommit(
    gitFacade: BranchReadingFacade,
    providerId: string,
    dir: string,
): Promise<boolean> {
    const branch = await gitFacade.getCurrentBranch(providerId, dir);
    if (!branch) {
        return false;
    }
    const local = await gitFacade.resolveRef(providerId, dir, `refs/heads/${branch}`);
    const remote = await gitFacade.resolveRef(providerId, dir, `refs/remotes/origin/${branch}`);
    const hasLocalCommit = local !== null;
    return hasLocalCommit && local !== remote;
}

type PublishingFacade = Pick<
    GitFacadeService,
    | 'resolveRef'
    | 'getCurrentBranch'
    | 'resetBranchTo'
    | 'commit'
    | 'push'
    | 'pull'
    | 'cloneOrPull'
    | 'removeLocalDir'
    | 'isInHistoryOf'
>;

/** A change made in a checkout, committed and pushed to the branch the checkout is on. */
export type CheckoutChange<T> = {
    provider: string;
    /** The repository the checkout is a copy of, cloned again when it had no commit to go back to. */
    owner: string;
    repo: string;
    dir: string;
    /** Left out, the git provider commits and pulls under its own name, as a plain commit does. */
    committer?: GitCommitter;
    gitOptions: GitFacadeOptions;
    /**
     * Write the change into the checkout and stage it, and answer what the caller needs back. Each
     * file or folder it writes is put in `touched` before it is written: a refused commit is taken
     * back for those only, so what another writer of a shared checkout has changed meanwhile stays.
     * After a refused push it runs again on the pulled checkout, so it reads what it changes again
     * there: writing back what it read the first time would undo what was pushed meanwhile.
     */
    writeAndStage: (touched: string[]) => Promise<T>;
    commitMessage: (written: T) => string;
    /**
     * Called with the folder of the checkout cloned anew after a refused first push to a repository
     * without a commit, before the change is written again: what was read from the old one is gone.
     */
    onNewCheckout?: (dir: string) => Promise<void>;
};

/**
 * Where one try left the checkout: the commit it started from, the branch it committed on, what it
 * wrote, the commit once it was made and what the change answered once it was written.
 */
type ChangeCommit<T> = {
    anchor: string | null;
    branch: string | null;
    touched: string[];
    sha: string | null;
    result: { written: T } | null;
};

/**
 * Where the commit of a try whose push failed stands once it is taken back: `taken back` when the
 * checkout is where the try started; `built on` when somebody committed on top of it in the copy, a
 * reader's pull included, so it can only go out with their commit; `gone` when the copy no longer
 * holds it; `left` when that could not be told or the checkout could not be set back.
 */
type CommitStanding = 'taken back' | 'built on' | 'gone' | 'left';

/**
 * Commit a change and push it. A push refused because somebody pushed after the pull, or because
 * the branch moved while the push was on its way, gets their commits pulled in, and the change is
 * written again on top of them and pushed once more. A commit whose push fails for good is taken
 * back: the next push from this checkout would otherwise publish a change the person was told had
 * failed, together with somebody else's. A commit that somebody built on in the copy cannot be taken
 * back without theirs: it is pushed once more as it is, after a pull.
 */
export async function commitAndPushChange<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
        const made = await startOfChange(gitFacade, change);
        try {
            return await commitAndPush(gitFacade, change, made);
        } catch (error) {
            const standing = await takeBackCommit(gitFacade, change, made);
            const hasAttemptLeft = attempt < PUSH_ATTEMPTS;
            const isMendedByPull = canPushAgainAfterPull(error);
            const mayTryAgain = hasAttemptLeft && isMendedByPull;
            const isLeft = standing === 'left';
            if (!mayTryAgain || isLeft) {
                throw error;
            }
            const isBuiltOn = standing === 'built on';
            if (isBuiltOn && made.result) {
                return await pushAgainUnderTheirs(gitFacade, change, made.result.written);
            }
            await bringInOtherPushes(gitFacade, change, made.anchor);
        }
    }
}

/**
 * Commit a change and push it once, with nothing taken back when the push fails: what a new branch
 * for a pull request needs, since nobody else pushes to it.
 */
export async function commitAndPushOnce<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
): Promise<T> {
    const made: ChangeCommit<T> = {
        anchor: null,
        branch: null,
        touched: [],
        sha: null,
        result: null,
    };
    return commitAndPush(gitFacade, change, made);
}

async function startOfChange<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
): Promise<ChangeCommit<T>> {
    const anchor = await gitFacade.resolveRef(change.provider, change.dir, 'HEAD');
    const branch = await gitFacade.getCurrentBranch(change.provider, change.dir);
    return { anchor, branch, touched: [], sha: null, result: null };
}

async function commitAndPush<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    made: ChangeCommit<T>,
): Promise<T> {
    const written = await change.writeAndStage(made.touched);
    const message = change.commitMessage(written);
    made.sha = await gitFacade.commit(change.provider, change.dir, message, change.committer);
    made.result = { written };
    await gitFacade.push({ dir: change.dir }, change.gitOptions);
    return written;
}

/**
 * Put the checkout back where `made` started, for what the change wrote only. Nothing is touched
 * when the branch is no longer where the change left it, because somebody committed after it:
 * setting it back would drop their commit. A checkout of a repository without a commit has nothing
 * to go back to: it goes, and the next use clones it again.
 */
async function takeBackCommit<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    made: ChangeCommit<T>,
): Promise<CommitStanding> {
    try {
        if (made.anchor === null) {
            await gitFacade.removeLocalDir(change.provider, change.owner, change.repo);
            return 'taken back';
        }
        const head = await gitFacade.resolveRef(change.provider, change.dir, 'HEAD');
        const branch = await gitFacade.getCurrentBranch(change.provider, change.dir);
        const isOnTheChangesBranch = branch !== null && branch === made.branch;
        if (!isOnTheChangesBranch) {
            leaveCommit(change, 'its copy is on another branch now');
            return 'left';
        }
        const changesHead = made.sha ?? made.anchor;
        const headIsTheChanges = head === changesHead;
        if (!headIsTheChanges) {
            return await standingUnderAnotherHead(gitFacade, change, made.sha, head);
        }
        const hasWritten = made.touched.length > 0;
        if (hasWritten) {
            await gitFacade.resetBranchTo(
                change.provider,
                change.dir,
                branch,
                made.anchor,
                made.touched,
            );
        }
        return 'taken back';
    } catch (error) {
        logger.warn(
            `Could not take back the unpublished commit in ${change.dir}: ${getErrorMessage(error)}`,
        );
        return 'left';
    }
}

/** Where the commit `sha` of a try stands when the checkout's HEAD is another commit, `head`. */
async function standingUnderAnotherHead<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    sha: string | null,
    head: string | null,
): Promise<CommitStanding> {
    if (sha === null || head === null) {
        leaveCommit(change, 'somebody committed after it');
        return 'left';
    }
    const isInHistory = await gitFacade.isInHistoryOf(change.provider, change.dir, sha, head);
    if (isInHistory === true) {
        return 'built on';
    }
    if (isInHistory === false) {
        return 'gone';
    }
    leaveCommit(change, 'somebody committed after it');
    return 'left';
}

function leaveCommit<T>(change: CheckoutChange<T>, reason: string): void {
    logger.warn(`Left the unpublished commit of ${change.dir} as it is: ${reason}.`);
}

/**
 * Push once more a commit somebody built on in the checkout, together with theirs, after pulling in
 * what was pushed meanwhile. The change is not written again: it is in the checkout's history.
 */
async function pushAgainUnderTheirs<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    written: T,
): Promise<T> {
    await gitFacade.pull(change.dir, change.committer, change.gitOptions);
    await gitFacade.push({ dir: change.dir }, change.gitOptions);
    return written;
}

/** Bring in what was pushed after the checkout's pull, into a checkout taken back to `anchor`. */
async function bringInOtherPushes<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    anchor: string | null,
): Promise<void> {
    if (anchor !== null) {
        await gitFacade.pull(change.dir, change.committer, change.gitOptions);
        return;
    }
    const dir = await gitFacade.cloneOrPull(
        { owner: change.owner, repo: change.repo, committer: change.committer },
        change.gitOptions,
    );
    await change.onNewCheckout?.(dir);
}
