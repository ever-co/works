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

/** A 403 that says one of these is about a limit or a right, and a new sign-in changes neither. */
const REFUSED_FOR_ANOTHER_REASON = /rate limit|write access|permission to \S+ denied/i;

/** The words of isomorphic-git and of the API of GitHub for a refused sign-in. */
const REFUSED_SIGN_IN_MESSAGE = /\bHTTP Error: 401\b|\bbad credentials\b/i;

function isRefusedGitRequest(candidate: { code?: unknown; data?: unknown }): boolean {
    if (candidate.code !== 'HttpError') return false;
    const data = candidate.data as { statusCode?: unknown; response?: unknown } | undefined;
    if (data?.statusCode === 401) return true;
    if (data?.statusCode !== 403) return false;
    return !REFUSED_FOR_ANOTHER_REASON.test(String(data.response ?? ''));
}

/**
 * Does this failure (or anything in its `cause` chain) say that a Git host refused the sign-in?
 * isomorphic-git writes `HTTP Error: 401 Unauthorized`, which names neither Git nor the host.
 */
export const isGitSignInError = (error: unknown): boolean => {
    if (typeof error === 'string') return REFUSED_SIGN_IN_MESSAGE.test(error);
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (current && typeof current === 'object' && !seen.has(current)) {
        seen.add(current);
        const candidate = current as {
            code?: unknown;
            message?: unknown;
            data?: unknown;
            cause?: unknown;
        };
        if (isRefusedGitRequest(candidate)) return true;
        const message = candidate.message;
        if (typeof message === 'string' && REFUSED_SIGN_IN_MESSAGE.test(message)) return true;
        current = candidate.cause;
    }
    return false;
};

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
