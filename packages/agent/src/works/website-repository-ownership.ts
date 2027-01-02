import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { GitRepositoryIdentity } from '@ever-works/plugin';
import type { WebsiteRepositoryRefusalCode } from '@ever-works/contracts/api';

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
 *     repository instead of making it reuses it only when it is provably this Work's, when it is
 *     still empty, or, for a Work from before the columns, when it is no other Work's website
 *     and it shows it is this Work's: a sign of the template in its own history, or an earlier
 *     website of this Work in this database. Anything else is somebody's own repository with
 *     the same name: an imported Work takes a unique name, a Work made in the app is refused.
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
    /** The account the Work belongs to. */
    readonly userId?: string | null;
    readonly websiteRepositoryFullName?: string | null;
    readonly websiteRepositoryId?: string | null;
    /** Set for an imported Work, which can take a unique website name (`sourceRepository.relatedRepositories`). */
    readonly sourceRepository?: object | null;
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

/** Another Work whose website a repository is (`WorkRepository.findOtherWebsiteWorks`). */
export interface OtherWebsiteWork {
    readonly id: string;
    readonly userId: string;
    /** The GitHub id that Work recorded when it made the repository under that name; null when none. */
    readonly recordedId: string | null;
}

/**
 * What a create that FOUND a repository, or a template update, may also ask about it. Each read
 * may throw: the question could not be answered, and nothing is written.
 */
export interface ExistingWebsiteRepositoryReads extends WebsiteRepositoryOwnershipReads {
    /**
     * Every OTHER Work of this database whose WEBSITE `owner/repo` is (recorded, or the name its
     * website role resolves to). A Work that only reads it, or works on it as its code, is not one.
     */
    otherWebsiteWorks(owner: string, repo: string): Promise<readonly OtherWebsiteWork[]>;
    /** The managed storage's own organization, where the repositories of every account share names. */
    isSharedOrganization(owner: string): boolean;
    /** No commit yet, or only the first commit GitHub writes when it creates a repository. */
    isEmpty(owner: string, repo: string): Promise<boolean>;
    /** The first sign of the website template in the repository's own history, in words; null when none. */
    templateSign(owner: string, repo: string): Promise<string | null>;
    /** What this database says about a website this Work already had, in words; null when nothing. */
    earlierWebsite(): Promise<string | null>;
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
     * `proven`: this Work created it (recorded id, and GitHub answers it). Not proven: empty, or a
     * Work from before the record whose website it shows it is; never deleted with the Work.
     * `note` says how it was recognised. `empty`: it holds nothing of anybody yet, so the website
     * is set up in it as in a repository this Work made.
     */
    | {
          readonly action: 'reuse';
          readonly proven: boolean;
          readonly note?: string;
          readonly empty?: boolean;
      }
    /**
     * A reserved name another repository already carries, or an imported Work's name taken by a
     * repository that is not its website: take a unique name instead.
     */
    | { readonly action: 'rename' }
    /**
     * Somebody's own repository with the website's name, and a Work made in the app, which has no
     * other name to take: nothing may be pushed to it ({@link websiteRepositoryTakenError}).
     */
    | { readonly action: 'taken' }
    /** The website of another Work too: nothing may be pushed to it ({@link websiteRepositorySharedError}). */
    | { readonly action: 'shared' }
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
 * The GitHub id this Work recorded for `target` when GitHub still answers that id for that name;
 * `null` otherwise (never recorded for it, or renamed, transferred or replaced since). A read
 * without an answer throws.
 */
export async function provenRecordedId(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    reads: Pick<WebsiteRepositoryOwnershipReads, 'identity'>,
): Promise<string | null> {
    if (!recordedForTarget(work, target)) {
        return null;
    }
    const id = (work.websiteRepositoryId ?? '').trim();
    if (!GITHUB_REPOSITORY_ID.test(id)) {
        return null;
    }
    const identity = await reads.identity(target.owner, target.repo);
    if (identity && sameIdentity(identity, id, target)) {
        return id;
    }
    return null;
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
    reads: ExistingWebsiteRepositoryReads,
): Promise<ExistingWebsiteRepositoryDecision> {
    const target = websiteRepositoryTarget(work);

    const recordedId = recordedWebsiteRepositoryId(work);
    if (recordedId) {
        // The id alone: a website the person renamed on GitHub is still the one this Work
        // created, and GitHub sends a write to the old name on to it. The delete wants the name too.
        const identity = await reads.identity(target.owner, target.repo);
        if (!identity) {
            throw noAnswerFromGitHub();
        }
        if (identity.id === recordedId) {
            return { action: 'reuse', proven: true };
        }
        return {
            action: 'refuse',
            reason: `GitHub answers ${identity.fullName} (id ${identity.id}) for it, not the repository this Work created (id ${recordedId})`,
        };
    }

    if (hasWebsiteRepositoryReservation(work)) {
        return { action: 'rename' };
    }

    const sharedWith = await otherWorksOwningWebsite(work, target, reads);
    if (sharedWith > 0) {
        return { action: 'shared' };
    }

    // Read first because it asks only this Work's own record, not GitHub. What this Work had
    // before speaks for the repository only when no other one was recorded: a recorded website
    // repository under another name is where that history happened.
    if (!recordsAnyWebsiteRepository(work)) {
        const earlier = await reads.earlierWebsite();
        if (earlier) {
            return unprovenReuse(`this Work already had it: ${earlier}`);
        }
    }
    const empty = await reads.isEmpty(target.owner, target.repo);
    if (empty) {
        return { ...unprovenReuse('it holds no commit of anybody yet'), empty: true };
    }
    const sign = await reads.templateSign(target.owner, target.repo);
    if (sign) {
        return unprovenReuse(sign);
    }

    if (work.sourceRepository) {
        return { action: 'rename' };
    }
    return { action: 'taken' };
}

/**
 * How many other Works the repository is the website of. A Work of this account always counts;
 * a Work of another account counts in the shared organization, or when it recorded making this
 * very repository (its name and the id GitHub answers now).
 */
async function otherWorksOwningWebsite(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    reads: Pick<
        ExistingWebsiteRepositoryReads,
        'identity' | 'otherWebsiteWorks' | 'isSharedOrganization'
    >,
): Promise<number> {
    const others = await reads.otherWebsiteWorks(target.owner, target.repo);
    if (others.length === 0) {
        return 0;
    }
    if (reads.isSharedOrganization(target.owner)) {
        return others.length;
    }
    const ofThisAccount = others.filter((other) => other.userId === work.userId);
    const recordedElsewhere = others.filter(
        (other) => other.userId !== work.userId && other.recordedId !== null,
    );
    if (recordedElsewhere.length === 0) {
        return ofThisAccount.length;
    }
    const identity = await reads.identity(target.owner, target.repo);
    const madeElsewhere = recordedElsewhere.filter(
        (other) => identity !== null && other.recordedId === identity.id,
    );
    return ofThisAccount.length + madeElsewhere.length;
}

function recordsAnyWebsiteRepository(work: WebsiteRepositoryOwner): boolean {
    return (work.websiteRepositoryFullName ?? '').trim() !== '';
}

function unprovenReuse(
    recognisedBy: string,
): Extract<ExistingWebsiteRepositoryDecision, { action: 'reuse' }> {
    return {
        action: 'reuse',
        proven: false,
        note: `it already exists and this Work has no record of creating it; reused because ${recognisedBy}, and never deleted with the Work`,
    };
}

/** The answer of every refusal to write to a website repository: code, full name, sentence. */
export function websiteRepositoryRefusal(
    code: WebsiteRepositoryRefusalCode,
    fullName: string,
    message: string,
) {
    return { status: 'error', code, repository: fullName, message };
}

/** What the decision on a forwarded website name reads: GitHub's ids, other Works, this Work's past. */
export type ForwardedWebsiteNameReads = WebsiteRepositoryOwnershipReads &
    Pick<
        ExistingWebsiteRepositoryReads,
        'otherWebsiteWorks' | 'isSharedOrganization' | 'earlierWebsite'
    >;

/** What a create for the website's name may do when GitHub answered it under another name. */
export type ForwardedWebsiteNameDecision =
    /** The website this Work recorded, renamed or moved by the person: write to it there. */
    | { readonly action: 'follow'; readonly id: string }
    /** Another repository left the name: the name is free, so the website is made there. */
    | { readonly action: 'create' }
    /**
     * A name the Work reserved, or an imported Work with no website of its own yet: the
     * website takes its unique name, as for a taken name, and the name keeps leading where it
     * leads.
     */
    | { readonly action: 'rename' }
    /**
     * The name is another Work's website, which may still reach its repository through the
     * name: a repository made there would end that.
     */
    | { readonly action: 'shared' }
    /** This Work had a website and no record of it: its own may have been renamed away. */
    | { readonly action: 'renameBack'; readonly reason: string }
    | { readonly action: 'refuse'; readonly reason: string };

/**
 * A create for `target` answered `answered` instead: GitHub forwards the old name of a
 * repository renamed or moved away from it, so the name now leads there. The id this Work
 * recorded for `target` says whose that repository is; a name it reserved and has not made yet
 * goes the way of a taken name; without either, the other Works and this Work's own past decide
 * (`decideUnrecordedForwardedName`). A name left free is checked against the other Works first.
 *
 * Reads fail loudly (the caller's create fails before anything is made or pushed).
 */
export async function decideForwardedWebsiteName(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    answered: string,
    reads: ForwardedWebsiteNameReads,
): Promise<ForwardedWebsiteNameDecision> {
    const recordedId = recordedIdFor(work, target);
    if (!recordedId && recordedForTarget(work, target)) {
        return { action: 'rename' };
    }
    if (!recordedId) {
        return decideUnrecordedForwardedName(work, target, answered, reads);
    }
    const identity = await reads.identity(target.owner, target.repo);
    if (!identity) {
        throw noAnswerFromGitHub();
    }
    if (identity.id === recordedId) {
        return { action: 'follow', id: recordedId };
    }
    const shared = await isAnotherWorksWebsite(work, target, reads);
    if (shared) {
        return { action: 'shared' };
    }
    return { action: 'create' };
}

/**
 * A forwarded name this Work has no record of. Another Work's website comes first, in the
 * order of `decideExistingWebsiteRepository`. A Work with a website past of its own (a deploy,
 * a template update, a finished run), and no record under another name where that past
 * happened, may have had its website renamed away: it stops and says how to get it back.
 * Otherwise an imported Work takes its unique name, and a Work made in the app, which cannot
 * carry another name, makes its website under the name GitHub no longer holds.
 */
async function decideUnrecordedForwardedName(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    answered: string,
    reads: ForwardedWebsiteNameReads,
): Promise<ForwardedWebsiteNameDecision> {
    const shared = await isAnotherWorksWebsite(work, target, reads);
    if (shared) {
        return { action: 'shared' };
    }
    if (!recordsAnyWebsiteRepository(work)) {
        const earlier = await reads.earlierWebsite();
        if (earlier) {
            return {
                action: 'renameBack',
                reason: `it now leads on to ${answered}, and this Work has no record of creating it, though ${earlier}. If that is this Work's website, rename or move it back to ${target.fullName}, then run this Work again. Otherwise, create this Work again under another name, then run it again`,
            };
        }
    }
    if (work.sourceRepository) {
        return { action: 'rename' };
    }
    return { action: 'create' };
}

async function isAnotherWorksWebsite(
    work: WebsiteRepositoryOwner,
    target: WebsiteRepositoryTarget,
    reads: ForwardedWebsiteNameReads,
): Promise<boolean> {
    const sharedWith = await otherWorksOwningWebsite(work, target, reads);
    return sharedWith > 0;
}

/** The 409 a refused reuse answers; nothing was pushed to the repository. */
export function websiteRepositoryNotOwnedError(
    fullName: string,
    reason: string,
): ConflictException {
    return new ConflictException(
        websiteRepositoryRefusal(
            'website_repository_not_owned',
            fullName,
            `Website repository ${fullName} is not this Work's, so nothing was written to it: ${reason}. Rename or move that repository on GitHub, or create this Work again under another name, then run it again.`,
        ),
    );
}

/**
 * The 409 for a repository that only shares the website's name: it names the repository and
 * the two ways out, since the person can act on neither from the run itself.
 */
export function websiteRepositoryTakenError(fullName: string): ConflictException {
    return new ConflictException(
        websiteRepositoryRefusal(
            'website_repository_taken',
            fullName,
            `Website repository ${fullName} already exists and holds nothing made for this Work, so nothing was written to it. Rename or move that repository on GitHub, or create this Work again under another name, then run it again.`,
        ),
    );
}

/**
 * The 409 for a website name that leads on to a repository renamed or moved away from it, which
 * may be this Work's own website: renamed back, the run goes on. Nothing was pushed.
 */
export function websiteRepositoryRenamedError(fullName: string, reason: string): ConflictException {
    return new ConflictException(
        websiteRepositoryRefusal(
            'website_repository_renamed',
            fullName,
            `Website repository ${fullName} was renamed or moved on GitHub, so nothing was written to it: ${reason}.`,
        ),
    );
}

/** The 409 for the website of another Work too; nothing was pushed to the repository. */
export function websiteRepositorySharedError(fullName: string): ConflictException {
    return new ConflictException(
        websiteRepositoryRefusal(
            'website_repository_shared',
            fullName,
            `Website repository ${fullName} is also the website of another Work, so nothing was written to it. Delete the other Work if it is yours, or create this Work again under another name, then run it again.`,
        ),
    );
}

/**
 * The 503 for a check GitHub or the database did not answer (a time-out, a rate limit, a
 * refusal): the repository was neither judged missing nor free, and nothing was written.
 */
export function websiteRepositoryCheckFailedError(
    fullName: string,
    error: unknown,
): ServiceUnavailableException {
    return new ServiceUnavailableException(
        websiteRepositoryRefusal(
            'website_repository_check_failed',
            fullName,
            `Whether website repository ${fullName} belongs to this Work could not be checked (${failureCode(error)}), so nothing was written to it. Run it again in a few minutes.`,
        ),
    );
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

/**
 * GitHub answered a name with a repository, then said nothing about it: not a refusal of this
 * Work, a check without an answer (`website_repository_check_failed`).
 */
function noAnswerFromGitHub(): Error {
    return Object.assign(new Error('GitHub did not say which repository the name is'), {
        code: 'no answer from GitHub',
    });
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
