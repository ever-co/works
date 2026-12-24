import type { GitRepository } from '@ever-works/plugin';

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
