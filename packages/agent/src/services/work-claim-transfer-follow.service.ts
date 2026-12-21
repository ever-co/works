import { getWorkCapabilities } from '@ever-works/contracts';
import type {
    RelatedRepositories,
    RepositoryRole,
    RepositoryTarget,
    SourceRepository,
    Work,
} from '../entities/work.entity';
import { retargetUrl } from './work-source-repository-refresh.service';

/**
 * Follow the repositories an owner-claim transferred, once the provider answers them at their
 * new home.
 *
 * The claim asks GitHub to transfer the Work's repositories to the claimant
 * (`ClaimController.attemptRepoTransfers`). GitHub answers 202 and the claimant accepts the
 * transfer later, on github.com, so the Work kept resolving its repositories under the previous
 * owner: GitHub redirects that name only until the previous owner creates a repository with
 * the same name, and from then on the Work writes into it.
 */

/** A repository's `owner/name`. */
export interface RepositoryName {
    readonly owner: string;
    readonly repo: string;
}

/** A repository the provider answers at its new home: the same id, under the claimant's login. */
export interface ConfirmedRepositoryMove {
    readonly from: RepositoryName;
    readonly to: RepositoryName;
}

/** The Work fields to write so it follows the moves; only the ones that change are present. */
export type ClaimTransferFollowPatch = Partial<
    Pick<Work, 'owner' | 'sourceRepository' | 'websiteRepositoryFullName'>
>;

const REPOSITORY_ROLES: readonly RepositoryRole[] = ['data', 'work', 'website'];

/**
 * Where the Work's repositories resolve once the moves are confirmed. A role that resolved to a
 * moved repository resolves to its new home; every other role resolves exactly where it did.
 *
 * The Work-level `owner` follows when it named the previous owner of a moved repository. A role
 * that resolved through it and did not move is then pinned where it lives, in
 * `sourceRepository.relatedRepositories`. A Work that records no `sourceRepository` has no
 * place for that pin, so `null`: following would move a repository that stayed.
 */
export function planClaimTransferFollow(
    work: Work,
    moves: readonly ConfirmedRepositoryMove[],
): ClaimTransferFollowPatch | null {
    const nextOwner = followedWorkOwner(work, moves);
    const source = work.sourceRepository ?? null;
    let related: RelatedRepositories | null = null;
    for (const role of rolesOf(work)) {
        const target = followedRole(work, role, moves, nextOwner);
        if (!target) {
            continue;
        }
        if (!source) {
            return null;
        }
        related = { ...source.relatedRepositories, ...related, [role]: target };
    }

    const patch: ClaimTransferFollowPatch = {};
    if (nextOwner) {
        patch.owner = nextOwner;
    }
    if (source) {
        const followed = followedSource(source, moves, related);
        if (followed) {
            patch.sourceRepository = followed;
        }
    }
    const websiteMove = findMoveByFullName(moves, work.websiteRepositoryFullName);
    if (websiteMove) {
        patch.websiteRepositoryFullName = fullNameOf(websiteMove.to);
    }
    return patch;
}

/**
 * The new Work-level owner, when the stored one is the previous owner of a repository one of
 * the Work's roles resolved to.
 */
function followedWorkOwner(
    work: Work,
    moves: readonly ConfirmedRepositoryMove[],
): string | undefined {
    const stored = (work.owner ?? '').trim();
    if (!stored) {
        return undefined;
    }
    for (const role of rolesOf(work)) {
        const move = findMove(moves, resolvedName(work, role));
        if (move && sameText(move.from.owner, stored)) {
            return move.to.owner;
        }
    }
    return undefined;
}

/** The roles this Work's kind provisions, and any other role its record names. */
function rolesOf(work: Work): RepositoryRole[] {
    const kindRoles = getWorkCapabilities(work.kind).repos;
    const recorded = work.sourceRepository?.relatedRepositories;
    return REPOSITORY_ROLES.filter((role) => kindRoles[role] || recorded?.[role]);
}

/**
 * The entry a role needs after the moves, or `null` when it resolves right without one: a
 * moved role with no entry whose new home is the new Work-level owner and the same name, or a
 * role that did not move and does not resolve through the Work-level owner that changes.
 */
function followedRole(
    work: Work,
    role: RepositoryRole,
    moves: readonly ConfirmedRepositoryMove[],
    nextOwner: string | undefined,
): RepositoryTarget | null {
    const entry = work.sourceRepository?.relatedRepositories?.[role];
    const resolved = resolvedName(work, role);
    const move = findMove(moves, resolved);
    if (move) {
        const resolvesThroughNextOwner =
            !entry && !!nextOwner && sameName(move.to, { owner: nextOwner, repo: resolved.repo });
        if (resolvesThroughNextOwner) {
            return null;
        }
        return { ...entry, owner: move.to.owner, repo: move.to.repo };
    }
    const resolvesThroughWorkOwner = !entry?.owner;
    if (nextOwner && resolvesThroughWorkOwner) {
        return { ...entry, owner: resolved.owner, repo: resolved.repo };
    }
    return null;
}

/** The record with every name that moved rewritten; `null` when none did. */
function followedSource(
    source: SourceRepository,
    moves: readonly ConfirmedRepositoryMove[],
    relatedRepositories: RelatedRepositories | null,
): SourceRepository | null {
    const next: SourceRepository = { ...source };
    let changed = false;
    if (relatedRepositories) {
        next.relatedRepositories = relatedRepositories;
        changed = true;
    }
    const move = findMove(moves, source);
    if (move) {
        next.owner = move.to.owner;
        next.repo = move.to.repo;
        next.url = retargetUrl(source.url, move.to.owner, move.to.repo);
        changed = true;
    }
    const auth = source.auth;
    if (auth?.mode === 'github_app_installation') {
        const authMove = findMoveByFullName(moves, auth.repoFullName);
        if (authMove) {
            next.auth = { ...auth, repoFullName: fullNameOf(authMove.to) };
            changed = true;
        }
    }
    if (!changed) {
        return null;
    }
    return next;
}

/** Where the role resolves now (`Work.getRelatedRepository`). */
function resolvedName(work: Work, role: RepositoryRole): RepositoryName {
    return { owner: work.getRepoOwner(role), repo: repoOf(work, role) };
}

function repoOf(work: Work, role: RepositoryRole): string {
    if (role === 'website') {
        return work.getWebsiteRepo();
    }
    if (role === 'work') {
        return work.getMainRepo();
    }
    return work.getDataRepo();
}

function findMove(
    moves: readonly ConfirmedRepositoryMove[],
    name: RepositoryName,
): ConfirmedRepositoryMove | undefined {
    return moves.find((move) => sameName(move.from, name));
}

function findMoveByFullName(
    moves: readonly ConfirmedRepositoryMove[],
    fullName: string | null | undefined,
): ConfirmedRepositoryMove | undefined {
    const trimmed = (fullName ?? '').trim();
    if (!trimmed) {
        return undefined;
    }
    return moves.find((move) => sameText(fullNameOf(move.from), trimmed));
}

function fullNameOf(name: RepositoryName): string {
    return `${name.owner}/${name.repo}`;
}

function sameName(a: RepositoryName, b: RepositoryName): boolean {
    return sameText(a.owner, b.owner) && sameText(a.repo, b.repo);
}

function sameText(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}
