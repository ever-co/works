import type { GitRepository } from '@ever-works/plugin';
import type { SourceRepository, Work } from '../entities/work.entity';
import {
    GITHUB_REPOSITORY_ID,
    decideOwnRepositoryDeletion,
    decideRecordedRepositoryDeletion,
    failureCode,
    type OwnRepositoryProof,
    type WebsiteRepositoryDeletionDecision,
    type WebsiteRepositoryOwnershipReads,
    type WebsiteRepositoryTarget,
} from './website-repository-ownership';

/**
 * Data and main repository ownership: may this Work delete the repository its `data` or `work`
 * role resolves to?
 *
 * Both roles resolve to a NAME, and the Work need not have made what carries it: a person can
 * link their own `recipes-data`, or own a project called `bakery` next to a Work with that slug.
 * So the proof is the one the website repository has: a create call of this Work made the
 * repository and recorded its GitHub id, no other Work names it, and GitHub still answers that
 * id under that name. Anything less keeps the repository.
 *
 * Where the id is recorded:
 *
 *   - `works.dataRepositoryId` / `works.mainRepositoryId`, with the full name it was made under,
 *     written by the generators when their create call made the repository;
 *   - on Ever Works Git storage `sourceRepository.repositoryId`: the platform makes ONE
 *     repository for both roles there and never adopts an existing one. A Work from before that
 *     id was stored goes by the name recorded then, in the platform's own organization only.
 *
 * A Work from before the two columns, on any other storage, has no record: its repositories are
 * never deleted with it.
 */

/** The storage whose one repository the platform always makes itself (`EverWorksGitProvider`). */
const EVER_WORKS_GIT_STORAGE = 'ever-works-git';

export type ContentRepositoryRole = 'data' | 'work';

/** The Work fields the decision reads; the `Work` entity satisfies it. */
export interface ContentRepositoryOwner {
    readonly storageProvider?: string | null;
    readonly sourceRepository?: Pick<
        SourceRepository,
        'owner' | 'repo' | 'repositoryId' | 'relatedRepositories'
    > | null;
    readonly dataRepositoryFullName?: string | null;
    readonly dataRepositoryId?: string | null;
    readonly mainRepositoryFullName?: string | null;
    readonly mainRepositoryId?: string | null;
    readonly generateStatus?: unknown;
    readonly generationStartedAt?: Date | null;
    getRepoOwner(role: ContentRepositoryRole): string;
    getDataRepo(): string;
    getMainRepo(): string;
}

/** What a Work stores about a repository its own create call made. */
export interface CreatedContentRepositoryRecord {
    dataRepositoryFullName?: string;
    dataRepositoryId?: string;
    mainRepositoryFullName?: string;
    mainRepositoryId?: string;
}

export function contentRepositoryTarget(
    work: ContentRepositoryOwner,
    role: ContentRepositoryRole,
): WebsiteRepositoryTarget {
    const owner = work.getRepoOwner(role);
    const repo = role === 'data' ? work.getDataRepo() : work.getMainRepo();
    return { owner, repo, fullName: `${owner}/${repo}` };
}

/** The GitHub id recorded for the name the role resolves to now; `null` without such a record. */
export function recordedContentRepositoryId(
    work: ContentRepositoryOwner,
    role: ContentRepositoryRole,
): string | null {
    const { fullName } = contentRepositoryTarget(work, role);
    const own = ownCreatedRecord(work, role);
    if (sameFullName(own.fullName, fullName)) {
        const id = validId(own.id);
        if (id) return id;
    }

    const source = work.sourceRepository;
    const isManaged = work.storageProvider === EVER_WORKS_GIT_STORAGE;
    if (isManaged && source && sameFullName(`${source.owner}/${source.repo}`, fullName)) {
        return validId(source.repositoryId);
    }
    return null;
}

/**
 * The record of a repository a create call answered. `null` when that call made nothing: the
 * provider answers a repository that already existed without an id.
 */
export function createdContentRepositoryRecord(
    role: ContentRepositoryRole,
    repository: Pick<GitRepository, 'id' | 'owner' | 'name'>,
): CreatedContentRepositoryRecord | null {
    const id = validId(repository.id);
    if (!id) return null;
    const fullName = `${repository.owner}/${repository.name}`;
    if (role === 'data') {
        return { dataRepositoryFullName: fullName, dataRepositoryId: id };
    }
    return { mainRepositoryFullName: fullName, mainRepositoryId: id };
}

/**
 * Record on the Work that a create call of its own made `repository`, in memory too. A record
 * that cannot be stored does not stop the run: without it the Work delete keeps the repository.
 */
export async function recordCreatedContentRepository(input: {
    work: Work;
    role: ContentRepositoryRole;
    repository: Pick<GitRepository, 'id' | 'owner' | 'name'>;
    store: (record: CreatedContentRepositoryRecord) => Promise<void>;
    warn: (message: string) => void;
}): Promise<void> {
    const { work, role, repository, store, warn } = input;
    const record = createdContentRepositoryRecord(role, repository);
    if (!record) return;
    Object.assign(work, record);
    try {
        await store(record);
    } catch (error) {
        warn(
            `Work ${work.id}: ${role} repository ${repository.owner}/${repository.name} was created but not recorded (${failureCode(error)}), so the Work delete keeps it`,
        );
    }
}

/**
 * `platformOrg` is the organization the platform creates its repositories in
 * (`config.everWorks.git.getOrg()`). Never throws: a read that fails keeps the repository.
 */
export async function decideContentRepositoryDeletion(
    work: ContentRepositoryOwner,
    role: ContentRepositoryRole,
    reads: WebsiteRepositoryOwnershipReads,
    platformOrg: string,
): Promise<WebsiteRepositoryDeletionDecision> {
    const target = contentRepositoryTarget(work, role);
    const recordedId = recordedContentRepositoryId(work, role);
    if (recordedId) {
        return decideRecordedRepositoryDeletion(target, recordedId, reads);
    }
    if (isPlatformRepositoryWithoutId(work, target, platformOrg)) {
        const proof: OwnRepositoryProof = {
            isOwn: (identity) => sameFullName(identity.fullName, target.fullName),
            expected: 'the repository the platform created for this Work',
        };
        return decideOwnRepositoryDeletion(target, proof, reads);
    }

    const unanswered = await answersNothing(target, reads);
    let whatNext = 'you can delete it on GitHub yourself';
    if (unanswered) {
        whatNext = 'and GitHub does not answer for it';
    } else if (isInOrganization(target, platformOrg)) {
        whatNext = 'support can remove it';
    }
    return {
        remove: false,
        target,
        reason: `nothing records that this Work created it, ${whatNext}`,
        unanswered,
    };
}

/**
 * Whether there can be a repository in that role although GitHub does not answer it. A Work that
 * never generated and links none has no repositories; one that recorded only the other role never
 * made this one; one from before the record that has generated can have both. On Ever Works Git
 * storage there is only the recorded one.
 */
export function mayHaveContentRepository(
    work: ContentRepositoryOwner,
    role: ContentRepositoryRole,
): boolean {
    const source = work.sourceRepository;
    if (source && work.storageProvider === EVER_WORKS_GIT_STORAGE) {
        const { fullName } = contentRepositoryTarget(work, role);
        return sameFullName(`${source.owner}/${source.repo}`, fullName);
    }
    const recordedNames = {
        data: work.dataRepositoryFullName,
        work: work.mainRepositoryFullName,
    };
    if (recordedNames[role] || source?.relatedRepositories?.[role]) return true;
    const hasRecord = Boolean(recordedNames.data || recordedNames.work);
    const hasGenerated = Boolean(work.generationStartedAt || work.generateStatus);
    return hasGenerated && !hasRecord;
}

/** Whether GitHub answers no repository under that name, or could not be asked. */
async function answersNothing(
    target: WebsiteRepositoryTarget,
    reads: WebsiteRepositoryOwnershipReads,
): Promise<boolean> {
    try {
        const identity = await reads.identity(target.owner, target.repo);
        return !identity;
    } catch {
        return true;
    }
}

/** Whether a repository lives in the platform's own organization, where no person can delete it. */
export function isInOrganization(target: WebsiteRepositoryTarget, organization: string): boolean {
    const name = organization.trim().toLowerCase();
    return name !== '' && target.owner.toLowerCase() === name;
}

/**
 * The repository the platform made for this Work before it stored the id. An id that is there
 * but no longer fits is not this case: it says the repository is another one.
 */
function isPlatformRepositoryWithoutId(
    work: ContentRepositoryOwner,
    target: WebsiteRepositoryTarget,
    platformOrg: string,
): boolean {
    const source = work.sourceRepository;
    if (!source || work.storageProvider !== EVER_WORKS_GIT_STORAGE) return false;
    const hasId = (source.repositoryId ?? '').trim() !== '';
    const isRecorded = sameFullName(`${source.owner}/${source.repo}`, target.fullName);
    return !hasId && isRecorded && isInOrganization(target, platformOrg);
}

/** The name and id a Work recorded for the `role` repository its own create call made. */
function ownCreatedRecord(
    work: ContentRepositoryOwner,
    role: ContentRepositoryRole,
): { fullName?: string | null; id?: string | null } {
    if (role === 'data') {
        return { fullName: work.dataRepositoryFullName, id: work.dataRepositoryId };
    }
    return { fullName: work.mainRepositoryFullName, id: work.mainRepositoryId };
}

function sameFullName(recorded: string | null | undefined, fullName: string): boolean {
    return (recorded ?? '').trim().toLowerCase() === fullName.toLowerCase();
}

function validId(value: string | null | undefined): string | null {
    const id = (value ?? '').trim();
    return GITHUB_REPOSITORY_ID.test(id) ? id : null;
}
