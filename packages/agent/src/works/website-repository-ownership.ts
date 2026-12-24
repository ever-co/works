import { ConflictException } from '@nestjs/common';
import type { GitRepositoryIdentity } from '@ever-works/plugin';

/**
 * Website repository ownership — may this Work delete, or reuse, the website repository its
 * `website` role resolves to?
 *
 * A Work's website repository is named after its slug (`<slug>-website`, `Work.getWebsiteRepo`)
 * unless a name is recorded for it, and a slug is unique per account only. Every Work on
 * managed storage (Ever Works Git) keeps its repositories in ONE GitHub org, shared by every
 * account and by every environment (dev, stage, prod, demo), and every call there uses the
 * platform's own token. So two Works of two accounts with the same slug resolve to the SAME
 * website repository, and the platform token can delete it for either of them.
 *
 * The rule here: a website repository is this Work's only when this Work CREATED it, which is
 * recorded at that moment (`works.websiteRepositoryFullName` + `works.websiteRepositoryId`, the
 * id from the provider's own create response). Anything less keeps the repository:
 *
 *   - **Delete** ({@link decideWebsiteRepositoryDeletion}): only with an id recorded for the
 *     name the Work resolves to now, no other Work of this database naming that repository,
 *     and GitHub still answering that id under that name (not renamed, transferred or
 *     replaced). A Work created before the columns has no id, so its website repository is
 *     never deleted by the Work delete.
 *   - **Reuse at creation** ({@link decideExistingWebsiteRepository}): a create that FOUND the
 *     repository instead of making it reuses it only when it is provably this Work's, or — for a
 *     Work from before the columns — when no other Work of this database names it (as before).
 *     A reserved name (managed storage) is never reused: the caller takes a unique name.
 *
 * Pure decisions over two reads, so the rule is tested without a database or GitHub.
 */

/** GitHub's numeric repository id, as the platform stores it. */
export const GITHUB_REPOSITORY_ID = /^[1-9][0-9]*$/;

/** The longest repository name GitHub accepts. */
const REPO_NAME_MAX_LENGTH = 100;

/** The Work fields the decisions read. */
export interface WebsiteRepositoryOwner {
    readonly id: string;
    readonly websiteRepositoryFullName?: string | null;
    readonly websiteRepositoryId?: string | null;
    getRepoOwner(role: 'website'): string;
    getWebsiteRepo(): string;
}

/** The two reads the decisions need, bound by the caller. */
export interface WebsiteRepositoryOwnershipReads {
    /**
     * The ids of every OTHER Work of this database whose repositories (recorded or derived)
     * include `owner/repo`. May throw: the database could not be asked.
     */
    otherWorksNaming(owner: string, repo: string): Promise<readonly string[]>;
    /**
     * GitHub's identity of `owner/repo` (its id and CURRENT full name, after redirects), `null`
     * when GitHub does not answer it. May throw: GitHub could not be asked.
     */
    identity(owner: string, repo: string): Promise<GitRepositoryIdentity | null>;
}

/** The website repository a Work resolves to right now. */
export interface WebsiteRepositoryTarget {
    readonly owner: string;
    readonly repo: string;
    readonly fullName: string;
}

/**
 * `remove: true` only when every check held; otherwise `reason` says why the repository stays.
 * (One shape rather than a union on `remove`: the agent package compiles without
 * `strictNullChecks`, where a boolean discriminant does not narrow.)
 */
export interface WebsiteRepositoryDeletionDecision {
    readonly remove: boolean;
    readonly target: WebsiteRepositoryTarget;
    readonly reason?: string;
    /**
     * GitHub answers no repository under that name, or could not be asked: nobody knows whether
     * one is there.
     */
    readonly unanswered?: boolean;
    /** Another Work of this database, of any account, names the repository. */
    readonly usedByAnotherWork?: boolean;
}

/** What GitHub must answer for a name before the Work delete may remove that repository. */
export interface OwnRepositoryProof {
    isOwn(identity: GitRepositoryIdentity): boolean;
    /** The repository meant, for the reason when GitHub answers another one. */
    readonly expected: string;
}

export type ExistingWebsiteRepositoryDecision =
    /**
     * `proven`: this Work created it (recorded id, and GitHub answers it). Not proven: a Work from
     * before the record, and no other Work names it — reused as before, never deleted; `note`
     * says so.
     */
    | { readonly action: 'reuse'; readonly proven: boolean; readonly note?: string }
    /** A reserved name another repository already carries: take a unique name instead. */
    | { readonly action: 'rename' }
    /** Not this Work's: nothing may be pushed to it. */
    | { readonly action: 'refuse'; readonly reason: string };

export function websiteRepositoryTarget(work: WebsiteRepositoryOwner): WebsiteRepositoryTarget {
    const owner = work.getRepoOwner('website');
    const repo = work.getWebsiteRepo();
    return { owner, repo, fullName: `${owner}/${repo}` };
}

/** Whether the recorded full name is the repository the Work resolves to now. */
function recordedForTarget(work: WebsiteRepositoryOwner, target: WebsiteRepositoryTarget): boolean {
    const recorded = (work.websiteRepositoryFullName ?? '').trim();
    return recorded !== '' && recorded.toLowerCase() === target.fullName.toLowerCase();
}

/**
 * GitHub's id of the website repository this Work created, when it was recorded for the name
 * the Work resolves to now; `null` otherwise (never recorded, or recorded for another name).
 */
export function recordedWebsiteRepositoryId(work: WebsiteRepositoryOwner): string | null {
    return recordedIdFor(work, websiteRepositoryTarget(work));
}

/** GitHub's id this Work recorded when its record names `target`; `null` otherwise. */
function recordedIdFor(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
): string | null {
    if (!recordedForTarget(work, target)) return null;
    const id = (work.websiteRepositoryId ?? '').trim();
    return GITHUB_REPOSITORY_ID.test(id) ? id : null;
}

/**
 * The website repository this Work recorded making under another account or name than the one
 * it resolves to now: the Work delete leaves it and says so. `null` when the record names the
 * repository the Work resolves to, or holds no GitHub id (a name reserved and never made).
 */
export function websiteRecordedUnderAnotherName(work: WebsiteRepositoryOwner): string | null {
    const recorded = (work.websiteRepositoryFullName ?? '').trim();
    const id = (work.websiteRepositoryId ?? '').trim();
    const made = recorded !== '' && GITHUB_REPOSITORY_ID.test(id);
    if (!made) return null;
    if (recordedForTarget(work, websiteRepositoryTarget(work))) return null;
    return recorded;
}

/** True when the Work reserved the name it resolves to now and has not created it yet. */
export function hasWebsiteRepositoryReservation(work: WebsiteRepositoryOwner): boolean {
    return (
        recordedForTarget(work, websiteRepositoryTarget(work)) &&
        recordedWebsiteRepositoryId(work) === null
    );
}

/**
 * The unique name a reserved website repository falls back to when its name is taken: the
 * same `-<7 hex of the Work id>` suffix `EverWorksGitProvider.buildRepoName` gives a data
 * repository on a collision, so a retry of the same Work picks the same name.
 */
export function uniqueWebsiteRepositoryName(repo: string, workId: string): string {
    const suffix = `-${workId.replace(/-/g, '').slice(0, 7)}`;
    const limit = REPO_NAME_MAX_LENGTH - suffix.length;
    const base = repo.length <= limit ? repo : repo.slice(0, limit).replace(/-+$/, '');
    return `${base}${suffix}`;
}

/**
 * May the Work delete its website repository? `remove: true` only when every check holds;
 * otherwise the reason it stays, in words a log line and the delete response can carry.
 * Never throws: a read that fails keeps the repository.
 */
export async function decideWebsiteRepositoryDeletion(
    work: WebsiteRepositoryOwner,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<WebsiteRepositoryDeletionDecision> {
    return decideRecordedRepositoryDeletion(
        websiteRepositoryTarget(work),
        recordedWebsiteRepositoryId(work),
        reads,
    );
}

/**
 * The checks themselves, for any repository of a Work: `recordedId` is the id a create call of
 * this Work got for `target`, or `null` when none was recorded.
 */
export async function decideRecordedRepositoryDeletion(
    target: WebsiteRepositoryTarget,
    recordedId: string | null,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<WebsiteRepositoryDeletionDecision> {
    if (!recordedId) {
        return {
            remove: false,
            target,
            reason: 'this Work has no record of creating it (no GitHub id was recorded for that name), so it may be another Work’s',
        };
    }
    const proof: OwnRepositoryProof = {
        isOwn: (identity) => sameIdentity(identity, recordedId, target),
        expected: `the repository this Work created (id ${recordedId})`,
    };
    return decideOwnRepositoryDeletion(target, proof, reads);
}

/** `remove: true` only when no other Work names `target` and GitHub answers what `proof` wants. */
export async function decideOwnRepositoryDeletion(
    target: WebsiteRepositoryTarget,
    proof: OwnRepositoryProof,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<WebsiteRepositoryDeletionDecision> {
    const keep = (reason: string): WebsiteRepositoryDeletionDecision => ({
        remove: false,
        target,
        reason,
    });

    let others: readonly string[];
    try {
        others = await reads.otherWorksNaming(target.owner, target.repo);
    } catch (error) {
        return keep(`the other Works naming it could not be listed (${failureCode(error)})`);
    }
    if (others.length > 0) {
        return { ...keep(`${others.length} other Work(s) name it`), usedByAnotherWork: true };
    }

    let identity: GitRepositoryIdentity | null;
    try {
        identity = await reads.identity(target.owner, target.repo);
    } catch (error) {
        return {
            ...keep(`GitHub could not be asked about it (${failureCode(error)})`),
            unanswered: true,
        };
    }
    if (!identity) {
        return {
            ...keep('GitHub does not answer it (already gone, or not readable)'),
            unanswered: true,
        };
    }
    if (!proof.isOwn(identity)) {
        return keep(
            `GitHub answers ${identity.fullName} (id ${identity.id}) for it, not ${proof.expected}: renamed, transferred or replaced`,
        );
    }
    return { remove: true, target };
}

/**
 * A create call FOUND the website repository instead of making it (the provider answered an
 * existing repository, with no id): may this Work push its website into it?
 *
 * Reads fail loudly (the caller's create fails before anything is pushed).
 */
export async function decideExistingWebsiteRepository(
    work: WebsiteRepositoryOwner,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<ExistingWebsiteRepositoryDecision> {
    const target = websiteRepositoryTarget(work);

    const recordedId = recordedWebsiteRepositoryId(work);
    if (recordedId) {
        const identity = await reads.identity(target.owner, target.repo);
        if (identity && sameIdentity(identity, recordedId, target)) {
            return { action: 'reuse', proven: true };
        }
        return {
            action: 'refuse',
            reason: identity
                ? `GitHub answers ${identity.fullName} (id ${identity.id}) for it, not the repository this Work created (id ${recordedId})`
                : 'GitHub does not answer the repository this Work created',
        };
    }

    if (hasWebsiteRepositoryReservation(work)) {
        return { action: 'rename' };
    }

    const others = await reads.otherWorksNaming(target.owner, target.repo);
    if (others.length > 0) {
        return {
            action: 'refuse',
            reason: `it already exists and ${others.length} other Work(s) name it`,
        };
    }
    return {
        action: 'reuse',
        proven: false,
        note: 'it already exists and this Work has no record of creating it; reused as before, and never deleted with the Work',
    };
}

/** What a create for the website's name may do when GitHub answered it under another name. */
export type ForwardedWebsiteNameDecision =
    /** The website this Work recorded, renamed or moved by the person: write to it there. */
    | { readonly action: 'follow'; readonly id: string }
    /** Another repository left the name: the name is free, so the website is made there. */
    | { readonly action: 'create' }
    /**
     * The Work reserved the name and made nothing yet: the website takes its unique name, as
     * for a taken name, and the name keeps leading where it leads.
     */
    | { readonly action: 'rename' }
    | { readonly action: 'refuse'; readonly reason: string };

/**
 * A create for `target` answered `answered` instead: GitHub forwards the old name of a
 * repository renamed or moved away from it, so the name now leads there. The id this Work
 * recorded for `target` says whose that repository is; a name it reserved and has not made yet
 * goes the way of a taken name; without either, nothing does.
 *
 * Reads fail loudly (the caller's create fails before anything is made or pushed).
 */
export async function decideForwardedWebsiteName(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    answered: string,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<ForwardedWebsiteNameDecision> {
    const recordedId = recordedIdFor(work, target);
    if (!recordedId && recordedForTarget(work, target)) {
        return { action: 'rename' };
    }
    if (!recordedId) {
        return {
            action: 'refuse',
            reason: `GitHub leads that name on to ${answered}, which was renamed or moved, and this Work has no record of creating it. If that is this Work's website, rename it back to ${target.repo}, then run this Work again`,
        };
    }
    const identity = await reads.identity(target.owner, target.repo);
    if (!identity) {
        return {
            action: 'refuse',
            reason: `GitHub leads that name on to ${answered} and does not say which repository that is`,
        };
    }
    if (identity.id === recordedId) {
        return { action: 'follow', id: recordedId };
    }
    return { action: 'create' };
}

/** The 409 a refused reuse answers; nothing was pushed to the repository. */
export function websiteRepositoryNotOwnedError(
    fullName: string,
    reason: string,
): ConflictException {
    return new ConflictException({
        status: 'error',
        code: 'website_repository_not_owned',
        message: `Website repository ${fullName} is not this Work's, so nothing was written to it: ${reason}.`,
    });
}

function sameIdentity(
    identity: GitRepositoryIdentity,
    recordedId: string,
    target: WebsiteRepositoryTarget,
): boolean {
    return (
        identity.id === recordedId &&
        identity.fullName.toLowerCase() === target.fullName.toLowerCase()
    );
}

/** A short code for a failure, never its message (which may carry a URL or a token hint). */
export function failureCode(error: unknown): string {
    if (error && typeof error === 'object') {
        const status = (error as { status?: unknown }).status;
        if (typeof status === 'number') return `HTTP ${status}`;
        const code = (error as { code?: unknown }).code;
        if (typeof code === 'string' && code) return code;
        const name = (error as { name?: unknown }).name;
        if (typeof name === 'string' && name) return name;
    }
    return 'unknown error';
}
