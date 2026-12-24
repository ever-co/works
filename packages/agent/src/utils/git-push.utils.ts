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

type PublishingFacade = Pick<
    GitFacadeService,
    'resolveRef' | 'getCurrentBranch' | 'resetBranchTo' | 'commit' | 'push' | 'pull'
>;

/** A change made in a checkout, committed and pushed to the branch the checkout is on. */
export type CheckoutChange<T> = {
    provider: string;
    dir: string;
    committer: GitCommitter;
    gitOptions: GitFacadeOptions;
    /**
     * Write the change into the checkout and stage it, and answer what the caller needs back. After
     * a refused push it runs again on the pulled checkout, so it reads what it changes again there:
     * writing back what it read the first time would undo what was pushed meanwhile.
     */
    writeAndStage: () => Promise<T>;
    commitMessage: (written: T) => string;
};

/**
 * Commit a change and push it. A push refused because somebody pushed after the pull, or because
 * the branch moved while the push was on its way, gets their commits pulled in, and the change is
 * written again on top of them and pushed once more. A commit whose push fails for good is taken
 * back: the next push from this checkout would otherwise publish a change the person was told had
 * failed, together with somebody else's.
 */
export async function commitAndPushChange<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
        const anchor = await gitFacade.resolveRef(change.provider, change.dir, 'HEAD');
        try {
            return await commitAndPushOnce(gitFacade, change);
        } catch (error) {
            await takeBackCommit(gitFacade, change, anchor);
            const canTryAgain = attempt < PUSH_ATTEMPTS && canPushAgainAfterPull(error);
            if (!canTryAgain) {
                throw error;
            }
            await gitFacade.pull(change.dir, change.committer, change.gitOptions);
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
    const written = await change.writeAndStage();
    const message = change.commitMessage(written);
    await gitFacade.commit(change.provider, change.dir, message, change.committer);
    await gitFacade.push({ dir: change.dir }, change.gitOptions);
    return written;
}

/** Point the checkout's branch back at `anchor`, the commit it was on before the change was written. */
async function takeBackCommit<T>(
    gitFacade: PublishingFacade,
    change: CheckoutChange<T>,
    anchor: string | null,
): Promise<void> {
    if (anchor === null) {
        return;
    }
    try {
        const branch = await gitFacade.getCurrentBranch(change.provider, change.dir);
        if (branch) {
            await gitFacade.resetBranchTo(change.provider, change.dir, branch, anchor);
        }
    } catch (error) {
        logger.warn(
            `Could not take back the unpublished commit in ${change.dir}: ${getErrorMessage(error)}`,
        );
    }
}
