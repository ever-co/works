import type { Work } from '@/lib/api/types-only';

/**
 * The Work's own account on the git provider, where every repository lives that is not recorded
 * elsewhere. The API answers the account of the data repository as `owner`: for a list whose data
 * was imported from somebody else that is their account, and the Work's own one is read from the
 * name of a repository of its own. An API without `repositoryNames` leaves `owner`.
 */
export function workAccount(
    work: Pick<Work, 'owner' | 'repositoryNames' | 'sourceRepository'>,
): string | undefined {
    const recorded = work.sourceRepository?.relatedRepositories;
    const names = work.repositoryNames;
    if (!recorded?.data?.owner || !names) {
        return work.owner;
    }
    if (!recorded.work?.owner && names.markdown) {
        return accountOf(names.markdown);
    }
    if (!recorded.website?.owner && names.website) {
        return accountOf(names.website);
    }
    return work.owner;
}

/** A repository name has no slash; an account can (a group in a group). */
function accountOf(fullName: string): string {
    return fullName.slice(0, fullName.lastIndexOf('/'));
}
