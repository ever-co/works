import 'reflect-metadata';
import { Work } from '../../entities/work.entity';
import {
    planClaimTransferFollow,
    type ClaimTransferFollowPatch,
    type ConfirmedRepositoryMove,
} from '../work-claim-transfer-follow.service';

const ORG = 'ever-works-cloud';
const CLAIMANT = 'alice';

/**
 * A managed (Ever Works Git) Directory Work as `managedRepositoryFields` records it: the org as
 * its owner, its one repository under the `work` and `data` roles, and the website repository it
 * made under the slug-derived name.
 */
function managedWork(over: Partial<Work> = {}): Work {
    return Object.assign(new Work(), {
        id: 'w-1',
        kind: 'directory',
        slug: 'awesome-go',
        owner: ORG,
        storageProvider: 'ever-works-git',
        gitProvider: 'github',
        user: { username: 'previous-owner' },
        sourceRepository: {
            url: `https://github.com/${ORG}/alice-awesome-go`,
            owner: ORG,
            repo: 'alice-awesome-go',
            type: 'data_repo',
            importedAt: new Date('2026-01-01T00:00:00Z'),
            repositoryId: '111111',
            relatedRepositories: {
                work: { owner: ORG, repo: 'alice-awesome-go' },
                data: { owner: ORG, repo: 'alice-awesome-go' },
            },
        },
        websiteRepositoryFullName: `${ORG}/awesome-go-website`,
        websiteRepositoryId: '222222',
        ...over,
    });
}

/** A Directory Work on its owner's own GitHub: no linked-repository record at all. */
function ownGithubWork(): Work {
    return Object.assign(new Work(), {
        id: 'w-2',
        kind: 'directory',
        slug: 'awesome-go',
        owner: 'bob',
        storageProvider: 'user-github',
        gitProvider: 'github',
        user: { username: 'bob' },
        sourceRepository: null,
        websiteRepositoryFullName: 'bob/awesome-go-website',
        websiteRepositoryId: '333333',
    });
}

function moved(from: string, to: string): ConfirmedRepositoryMove {
    const [fromOwner, fromRepo] = from.split('/');
    const [toOwner, toRepo] = to.split('/');
    return { from: { owner: fromOwner, repo: fromRepo }, to: { owner: toOwner, repo: toRepo } };
}

function resolvedAfter(work: Work, patch: ClaimTransferFollowPatch | null): Work {
    return Object.assign(work, patch);
}

describe('planClaimTransferFollow', () => {
    it('points every role of a managed Work at the claimant once both repositories moved', () => {
        const work = managedWork();
        const patch = planClaimTransferFollow(work, [
            moved(`${ORG}/alice-awesome-go`, `${CLAIMANT}/alice-awesome-go`),
            moved(`${ORG}/awesome-go-website`, `${CLAIMANT}/awesome-go-website`),
        ]);

        expect(patch).toEqual({
            owner: CLAIMANT,
            sourceRepository: expect.objectContaining({
                url: `https://github.com/${CLAIMANT}/alice-awesome-go`,
                owner: CLAIMANT,
                repo: 'alice-awesome-go',
                repositoryId: '111111',
                relatedRepositories: {
                    work: { owner: CLAIMANT, repo: 'alice-awesome-go' },
                    data: { owner: CLAIMANT, repo: 'alice-awesome-go' },
                },
            }),
            websiteRepositoryFullName: `${CLAIMANT}/awesome-go-website`,
        });
        const followed = resolvedAfter(work, patch);
        expect(followed.getRepoOwner('data')).toBe(CLAIMANT);
        expect(followed.getRepoOwner('website')).toBe(CLAIMANT);
        expect(followed.getWebsiteRepo()).toBe('awesome-go-website');
    });

    it('keeps a repository that did not move where it lives when the Work owner follows', () => {
        const work = managedWork();
        const patch = planClaimTransferFollow(work, [
            moved(`${ORG}/alice-awesome-go`, `${CLAIMANT}/alice-awesome-go`),
        ]);

        expect(patch?.owner).toBe(CLAIMANT);
        expect(patch?.sourceRepository?.relatedRepositories?.website).toEqual({
            owner: ORG,
            repo: 'awesome-go-website',
        });
        expect(patch).not.toHaveProperty('websiteRepositoryFullName');
        const followed = resolvedAfter(work, patch);
        expect(followed.getRepoOwner('data')).toBe(CLAIMANT);
        expect(followed.getRepoOwner('website')).toBe(ORG);
    });

    it('changes nothing on a Work with no record to keep the repositories that stayed', () => {
        const patch = planClaimTransferFollow(ownGithubWork(), [
            moved('bob/awesome-go-website', `${CLAIMANT}/awesome-go-website`),
        ]);

        expect(patch).toBeNull();
    });

    it('follows a Work with no record when every role it resolves moved', () => {
        const patch = planClaimTransferFollow(ownGithubWork(), [
            moved('bob/awesome-go-data', `${CLAIMANT}/awesome-go-data`),
            moved('bob/awesome-go', `${CLAIMANT}/awesome-go`),
            moved('bob/awesome-go-website', `${CLAIMANT}/awesome-go-website`),
        ]);

        expect(patch).toEqual({
            owner: CLAIMANT,
            websiteRepositoryFullName: `${CLAIMANT}/awesome-go-website`,
        });
    });

    it('changes nothing when no repository of the Work moved', () => {
        const patch = planClaimTransferFollow(managedWork(), [
            moved(`${ORG}/another-work-data`, `${CLAIMANT}/another-work-data`),
        ]);

        expect(patch).toEqual({});
    });
});
