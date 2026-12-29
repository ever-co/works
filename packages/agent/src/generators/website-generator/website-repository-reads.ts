import type { GitRepository } from '@ever-works/plugin';
import { GitFacadeService } from '../../facades/git.facade';
import { WorkRepository } from '../../database/repositories/work.repository';
import { Work } from '../../entities/work.entity';
import { config } from '../../config';
import {
    decideExistingWebsiteRepository,
    decideForwardedWebsiteName,
    websiteRepositoryCheckFailedError,
    websiteRepositoryTarget,
    type ExistingWebsiteRepositoryDecision,
    type ExistingWebsiteRepositoryReads,
    type ForwardedWebsiteNameDecision,
    type ForwardedWebsiteNameReads,
    type WebsiteRepositoryTarget,
    type WebsiteRepositoryOwnershipReads,
} from '../../works/website-repository-ownership';

/** The template a website is set up from, as the resolver names it. */
export type TemplateCoordinates = { readonly owner: string; readonly repo: string };

type ProviderOptions = { userId: string; providerId: string; workId: string };

/**
 * What a template switch knows of the website before it: the template it was set up from (null
 * when that template can no longer be read) and the template commit last applied to it.
 */
export interface PreviousWebsiteTemplate {
    readonly template: TemplateCoordinates | null;
    readonly lastCommit: string | null;
}

/** The message and files of the commit GitHub writes when it creates a repository with a README. */
const GITHUB_FIRST_COMMIT_MESSAGE = 'Initial commit';
const GITHUB_FIRST_COMMIT_FILES: ReadonlySet<string> = new Set([
    'README.md',
    'LICENSE',
    '.gitignore',
]);

/**
 * The template's own commits change `package.json`, the content step never writes it, and the
 * setup pushes the template's history as it is: a website made from the template holds commits
 * the template knows, and its recent `package.json` commits are where they show.
 */
const TEMPLATE_SIGN_PATH = 'package.json';
const TEMPLATE_SIGN_COMMITS = 10;

/**
 * When the service started recording the website repository a run creates. A run that started
 * before it could make a website without leaving a record; a later one that made a website
 * recorded it, so a later run that finished proves nothing (it may have skipped the website).
 */
const WEBSITE_RECORD_SINCE = new Date('2026-12-09T03:00:00.000Z');

/** The commit the template update writes when it replaces a website's files (`WebsiteUpdateService`). */
const TEMPLATE_UPDATE_COMMIT_PREFIX = 'Update website from template (';

/** No commit, or only the first commit GitHub writes with a README, a licence or a .gitignore. */
export async function isEmptyWebsiteRepository(
    gitFacade: GitFacadeService,
    owner: string,
    repo: string,
    providerOptions: ProviderOptions,
): Promise<boolean> {
    const branches = await gitFacade.listBranches(owner, repo, providerOptions);
    if (branches.length === 0) {
        return true;
    }
    if (branches.length > 1) {
        return false;
    }
    const branch = branches[0].name;
    const latest = await gitFacade.getLatestCommit(owner, repo, branch, providerOptions);
    const firstMessage = (latest?.message ?? '').trim();
    if (firstMessage !== GITHUB_FIRST_COMMIT_MESSAGE) {
        return false;
    }
    const tree = await gitFacade.getRepositoryTree(
        owner,
        repo,
        branch,
        { recursive: true, maxEntries: GITHUB_FIRST_COMMIT_FILES.size + 1 },
        providerOptions,
    );
    if (!tree || tree.truncated) {
        return false;
    }
    return tree.entries.every(
        (entry) => entry.type === 'blob' && GITHUB_FIRST_COMMIT_FILES.has(entry.path),
    );
}

/**
 * What the website create and the template update read from GitHub and from this Work's record
 * to decide whether a website repository that already exists is this Work's
 * (`decideExistingWebsiteRepository`). Without a Work store, no other Work is seen and no
 * earlier run is found.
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

    /**
     * The decision on a website name GitHub answered under another one; a read without an
     * answer stops it with `website_repository_check_failed`.
     */
    async decideForwarded(
        work: Work,
        workOwnerId: string,
        target: WebsiteRepositoryTarget,
        answered: string,
    ): Promise<ForwardedWebsiteNameDecision> {
        const reads = this.forwarded(work, workOwnerId);
        try {
            return await decideForwardedWebsiteName(work, target, answered, reads);
        } catch (error) {
            throw websiteRepositoryCheckFailedError(target.fullName, error);
        }
    }

    /** The reads of the decision on a forwarded website name (`decideForwardedWebsiteName`). */
    forwarded(
        work: Work,
        workOwnerId: string,
        previous?: PreviousWebsiteTemplate,
    ): ForwardedWebsiteNameReads {
        return {
            ...this.ownership(work, workOwnerId),
            otherWebsiteWorks: async (owner, repo) =>
                this.workRepository
                    ? this.workRepository.findOtherWebsiteWorks(owner, repo, work.id)
                    : [],
            isSharedOrganization: (owner) =>
                owner.toLowerCase() === config.everWorks.git.getOrg().toLowerCase(),
            earlierWebsite: () => this.earlierWebsiteOf(work, previous),
        };
    }

    /**
     * The ownership decision for the Work's website repository, which exists; a read without
     * an answer stops it with `website_repository_check_failed`. `found` is what a create call
     * answered, when there was one.
     */
    async decide(
        work: Work,
        workOwnerId: string,
        template: TemplateCoordinates,
        found: GitRepository | null,
        previous?: PreviousWebsiteTemplate,
    ): Promise<ExistingWebsiteRepositoryDecision> {
        const reads = this.existing(work, workOwnerId, template, found, previous);
        try {
            return await decideExistingWebsiteRepository(work, reads);
        } catch (error) {
            const target = websiteRepositoryTarget(work);
            throw websiteRepositoryCheckFailedError(target.fullName, error);
        }
    }

    private existing(
        work: Work,
        workOwnerId: string,
        template: TemplateCoordinates,
        found: GitRepository | null,
        previous?: PreviousWebsiteTemplate,
    ): ExistingWebsiteRepositoryReads {
        const templates = [template];
        if (previous?.template) {
            templates.push(previous.template);
        }
        const providerOptions: ProviderOptions = {
            userId: workOwnerId,
            providerId: work.gitProvider,
            workId: work.id,
        };
        return {
            ...this.forwarded(work, workOwnerId, previous),
            isEmpty: (owner, repo) => this.isEmptyRepository(owner, repo, found, providerOptions),
            templateSign: (owner, repo) =>
                this.templateSignOf(owner, repo, templates, providerOptions),
        };
    }

    private async isEmptyRepository(
        owner: string,
        repo: string,
        found: GitRepository | null,
        providerOptions: ProviderOptions,
    ): Promise<boolean> {
        if (found?.empty === true) {
            return true;
        }
        return isEmptyWebsiteRepository(this.gitFacade, owner, repo, providerOptions);
    }

    /** The first sign of one of the templates in the website's recent `package.json` commits, in words. */
    private async templateSignOf(
        owner: string,
        repo: string,
        templates: readonly TemplateCoordinates[],
        providerOptions: ProviderOptions,
    ): Promise<string | null> {
        const commits = await this.gitFacade.listFileCommits(
            owner,
            repo,
            TEMPLATE_SIGN_PATH,
            providerOptions,
            TEMPLATE_SIGN_COMMITS,
        );
        for (const commit of commits) {
            if (commit.message.startsWith(TEMPLATE_UPDATE_COMMIT_PREFIX)) {
                return `it holds a template update commit (${commit.sha.slice(0, 7)})`;
            }
            const template = await this.templateKnowing(commit.sha, templates, providerOptions);
            if (template) {
                return `it holds commit ${commit.sha.slice(0, 7)} of the template ${template.owner}/${template.repo}`;
            }
        }
        return null;
    }

    /** The first of the templates whose history holds the commit `sha`; null when none does. */
    private async templateKnowing(
        sha: string,
        templates: readonly TemplateCoordinates[],
        providerOptions: ProviderOptions,
    ): Promise<TemplateCoordinates | null> {
        for (const template of templates) {
            const known = await this.gitFacade.getCommitShaForRef(
                template.owner,
                template.repo,
                sha,
                providerOptions,
            );
            if (known) {
                return template;
            }
        }
        return null;
    }

    /** What this Work's own record says about a website it already had, in words. */
    private async earlierWebsiteOf(
        work: Work,
        previous?: PreviousWebsiteTemplate,
    ): Promise<string | null> {
        if (work.deployProjectId || work.deploymentState) {
            return 'it was deployed';
        }
        const appliedUpdate = work.websiteTemplateLastCommit || previous?.lastCommit;
        if (appliedUpdate) {
            return 'a template update was applied to it';
        }
        if (!this.workRepository) {
            return null;
        }
        const finished = await this.workRepository.hasFinishedGeneration(
            work.id,
            WEBSITE_RECORD_SINCE,
        );
        if (finished) {
            return 'a run of this Work finished before website repositories were recorded';
        }
        return null;
    }
}
