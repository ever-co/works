import type { GitRepository } from '@ever-works/plugin';

type RepositoryName = Pick<GitRepository, 'owner' | 'name'>;

const MOVED_REPOSITORY_MESSAGE = /repository is now (called|at) /i;

/** What a person reads when the repository asked for answers under another name. */
export function movedRepositoryMessage(
    current: RepositoryName,
    expected: RepositoryName,
    contextLabel: string,
): string {
    const subject = `The ${contextLabel.charAt(0).toLowerCase()}${contextLabel.slice(1)}`;
    const currentName = `${current.owner}/${current.name}`;
    if (current.owner === expected.owner) {
        return `${subject} is now called ${currentName}. Rename it back to ${expected.name}, then run it again.`;
    }
    return `${subject} is now at ${currentName}. Move it back to ${expected.owner}/${expected.name}, then run it again.`;
}

export function isMovedRepositoryMessage(message: string): boolean {
    return MOVED_REPOSITORY_MESSAGE.test(message);
}

export function assertCreatedRepositoryTarget(
    createdRepository: GitRepository,
    expectedOwner: string,
    expectedName: string,
    contextLabel: string,
): GitRepository {
    if (createdRepository.owner === expectedOwner && createdRepository.name === expectedName) {
        return createdRepository;
    }

    throw new Error(
        `${contextLabel} was created as ${createdRepository.fullName}, but the work expects ${expectedOwner}/${expectedName}. ` +
            'This usually means the connected Git account does not match the work owner.',
    );
}

/** The same check for a data or markdown repository, which a Work only uses under its own name. */
export function assertContentRepositoryTarget(
    createdRepository: GitRepository,
    expectedOwner: string,
    expectedName: string,
    contextLabel: string,
): GitRepository {
    const askedFor = `${expectedOwner}/${expectedName}`.toLowerCase();
    const wasForwarded = createdRepository.movedFrom?.toLowerCase() === askedFor;

    // GitHub does not report other capitals as a move. Only a repository the call made has an id.
    const wasFound = !createdRepository.id;
    const hasOtherName = createdRepository.name !== expectedName;
    const wasRenamed = wasFound && hasOtherName && createdRepository.owner === expectedOwner;

    if (wasForwarded || wasRenamed) {
        const expected = { owner: expectedOwner, name: expectedName };
        throw new Error(movedRepositoryMessage(createdRepository, expected, contextLabel));
    }
    return assertCreatedRepositoryTarget(
        createdRepository,
        expectedOwner,
        expectedName,
        contextLabel,
    );
}

/**
 * Does this clone failure (or anything in its `cause` chain) say the remote
 * repository was not found? Matches isomorphic-git's `HttpError` with status
 * 404 (`HTTP Error: 404 Not Found`) and `RepositoryNotReadyError`
 * (`code: 'repository_not_ready'`). Auth failures (401/403) and every other
 * error are NOT a missing repository.
 */
export const isRepositoryNotFoundError = (error: unknown): boolean => {
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (current && typeof current === 'object' && !seen.has(current)) {
        seen.add(current);
        const candidate = current as {
            code?: unknown;
            message?: unknown;
            data?: { statusCode?: unknown };
            cause?: unknown;
        };
        if (candidate.code === 'repository_not_ready') return true;
        if (candidate.code === 'HttpError' && candidate.data?.statusCode === 404) return true;
        if (
            typeof candidate.message === 'string' &&
            /\bHTTP Error: 404\b/i.test(candidate.message)
        ) {
            return true;
        }
        current = candidate.cause;
    }
    return false;
};
