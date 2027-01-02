import {
    FLEET_PUSH_CREDENTIAL_UNRESOLVED_REASON,
    describeFleetPushCredentialRefusal,
} from '@ever-works/contracts';

/** What `POST /api/works/:id/source/refresh` answers when the check could be made. */
export interface WorkSourceRefreshResponse {
    status: 'success';
    outcome: 'updated' | 'unchanged';
    changed: boolean;
    previous: string | null;
    current: string | null;
}

/** The reasons of a `409`, each with the key of its sentence. */
const REFUSAL_KEYS = {
    'work-not-found': 'workNotFound',
    'not-github': 'notGithub',
    'no-linked-repository': 'noLinkedRepository',
    'repository-not-found': 'repositoryNotFound',
    'repository-id-mismatch': 'repositoryIdMismatch',
    'invalid-repository-name': 'invalidRepositoryName',
    'installation-no-longer-covers-repository': 'installationNoLongerCovers',
    'lookup-failed': 'lookupFailed',
} as const;

type RefusalReason = keyof typeof REFUSAL_KEYS;
export type RepositoryRefusalKey = (typeof REFUSAL_KEYS)[RefusalReason];

export type RepositoryNameCheckResult =
    | { outcome: 'moved'; previous: string; current: string }
    /** Same name, now read through another GitHub App installation. */
    | { outcome: 'reconnected'; current: string }
    | { outcome: 'unchanged'; current: string }
    | { outcome: 'refused'; refusal: RepositoryRefusalKey; previous: string }
    | { outcome: 'notAllowed' }
    | { outcome: 'failed'; message?: string };

function isRefusalReason(reason: unknown): reason is RefusalReason {
    return typeof reason === 'string' && Object.hasOwn(REFUSAL_KEYS, reason);
}

export function repositoryRefusalKey(reason: unknown): RepositoryRefusalKey | null {
    if (!isRefusalReason(reason)) {
        return null;
    }
    return REFUSAL_KEYS[reason];
}

export function repositoryNameCheckResult(
    answer: WorkSourceRefreshResponse,
): RepositoryNameCheckResult {
    const previous = answer.previous ?? '';
    const current = answer.current ?? previous;
    if (!answer.changed) {
        return { outcome: 'unchanged', current };
    }
    const keptItsName = previous.toLowerCase() === current.toLowerCase();
    if (keptItsName) {
        return { outcome: 'reconnected', current };
    }
    return { outcome: 'moved', previous, current };
}

const NO_COVERING_INSTALLATION = describeFleetPushCredentialRefusal(
    FLEET_PUSH_CREDENTIAL_UNRESOLVED_REASON,
);

/**
 * A run that was refused because no GitHub App installation covers its repository. That is
 * how a renamed or transferred repository shows up when the platform could not follow it.
 */
export function mayHaveMovedRepository(runError: string | null): boolean {
    return runError !== null && runError.includes(NO_COVERING_INSTALLATION);
}
