import { GitFacadeService } from '../../facades/git.facade';
import { WorkRepository } from '../../database/repositories/work.repository';
import { Work } from '../../entities/work.entity';
import { type WebsiteRepositoryOwnershipReads } from '../../works/website-repository-ownership';

/**
 * What the website create reads from GitHub and from the Work store to decide whether a website
 * repository that already exists is this Work's. Without a Work store, no other Work is seen.
 */
export class WebsiteRepositoryReads {
    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly workRepository?: WorkRepository,
    ) {}

    ownership(work: Work, workOwnerId: string): WebsiteRepositoryOwnershipReads {
        return {
            otherWorksNaming: async (owner, repo) =>
                this.workRepository
                    ? this.workRepository.findOtherWorksResolvingToRepository(owner, repo, work.id)
                    : [],
            identity: (owner, repo) =>
                this.gitFacade.getRepositoryIdentity(owner, repo, {
                    userId: workOwnerId,
                    providerId: work.gitProvider,
                    workId: work.id,
                }),
        };
    }
}
