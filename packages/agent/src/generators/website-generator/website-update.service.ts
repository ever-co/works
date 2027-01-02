import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { GitFacadeService } from '../../facades/git.facade';
import { BranchSyncService, BranchSyncSummary } from './branch-sync.service';
import { Work } from '../../entities/work.entity';
import { User } from '../../entities/user.entity';
import { getWebsiteTemplateBranch } from './config/website-template.config';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { withOwnCheckouts } from '../../utils/own-checkout.utils';
import { getWorkOwner } from '../../utils/work.utils';
import { WebsiteTemplateResolverService } from './website-template-resolver.service';
import { templateCheckoutHasFiles } from './template-checkout.utils';
import { addMissingStartFile, copyDeployWorkflows } from './deploy-workflow-files';
import {
    assertNotAppWorkTemplateTarget,
    assertRepositoryRole,
} from '../../works/repository-work-guard';
import { SiteContentWebsiteRendererService } from '../site-content/site-content-website-renderer.service';
import { WorkRepository } from '../../database/repositories/work.repository';
import {
    websiteRepositoryNotOwnedError,
    websiteRepositorySharedError,
    websiteRepositoryTakenError,
    websiteRepositoryTarget,
} from '../../works/website-repository-ownership';
import {
    isEmptyWebsiteRepository,
    WebsiteRepositoryReads,
    type PreviousWebsiteTemplate,
    type TemplateCoordinates,
} from './website-repository-reads';

/** A template switch: the template the website had until now and the commit last applied from it. */
export interface WebsiteTemplateSwitch {
    readonly fromTemplateId: string | null;
    readonly lastCommit: string | null;
}

/** The deploy workflows to bring up to date, and the website branch that is deployed. */
export interface DeployWorkflowUpdate {
    readonly branch: string;
    readonly workflowFiles: readonly string[];
}

/** What a website got so that its hosting provider can start a deploy. */
export interface StartFileUpdate {
    /** The files added to what the website holds, as paths in the repository. */
    readonly added: readonly string[];
    /** The website had nothing on the deployed branch, so it got the template's content. */
    readonly isFilled: boolean;
}

/** The deploy workflows to write, and how the commit describes them. */
interface WorkflowCommit {
    readonly branch: string;
    readonly message: string;
    readonly write: (templateDir: string, websiteDir: string) => Promise<string[]>;
}

type TemplateRef = { owner: string; repo: string };

type CheckoutFailure = { message: string; code?: unknown; owner?: unknown; repo?: unknown };

function gitOptionsOf(work: Work) {
    return { userId: getWorkOwner(work).id, providerId: work.gitProvider, workId: work.id };
}

function websiteName(work: Work): string {
    return `${work.getRepoOwner('website')}/${work.getWebsiteRepo()}`;
}

/**
 * A template checkout that must exist refuses with `repository_not_ready` when the branch is not on
 * the template (or the clone answered nothing); the person reads which branch, and that nothing
 * was changed.
 */
function templateFailureReason(
    error: CheckoutFailure,
    template: TemplateRef,
    branch: string,
): string {
    const notReady = error.code === 'repository_not_ready';
    const sameOwner = error.owner === template.owner;
    const sameRepo = error.repo === template.repo;
    const isTemplateCheckout = notReady && sameOwner && sameRepo;
    if (!isTemplateCheckout) {
        return error.message;
    }
    return `The template ${template.owner}/${template.repo} has no branch '${branch}', so the website was not changed.`;
}

@Injectable()
export class WebsiteUpdateService {
    private readonly logger = new Logger(WebsiteUpdateService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly branchSyncService: BranchSyncService,
        private readonly websiteTemplateResolver: WebsiteTemplateResolverService,
        // Kind-aware generation: see WebsiteGeneratorService. @Optional() and
        // appended last so existing positional constructions keep working.
        @Optional() private readonly siteContentRenderer?: SiteContentWebsiteRendererService,
        // The update writes only to the Work's own website repository, as the website create
        // decides it. @Optional() and appended last for the same positional constructions;
        // unbound, the update writes to the repository it finds, as before.
        @Optional() private readonly workRepository?: WorkRepository,
    ) {}

    /**
     * Makes the template's branch the default branch of the website, where GitHub looks for the
     * workflows it can start. Refuses a repository that is not this Work's, as
     * {@link updateRepository} does, so a caller may write to the website after it.
     */
    async makeTemplateBranchDefault(work: Work): Promise<void> {
        assertRepositoryRole(work, 'website');
        assertNotAppWorkTemplateTarget(work, 'default branch update');

        const workOwner = getWorkOwner(work);
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        await this.assertOwnWebsiteRepository(work, workOwner.id, template);
        await this.ensureTemplateDefaultBranch(work, workOwner.id);
    }

    private async ensureTemplateDefaultBranch(work: Work, userId: string): Promise<void> {
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        const targetBranch = template.branch;
        const websiteOwner = work.getRepoOwner('website');
        const websiteRepo = work.getWebsiteRepo();

        try {
            const branches = await this.gitFacade.listBranches(websiteOwner, websiteRepo, {
                userId,
                providerId: work.gitProvider,
                workId: work.id,
            });

            if (!branches.some((branch) => branch.name === targetBranch)) {
                this.logger.warn(
                    `Cannot set default branch to '${targetBranch}' for ${websiteOwner}/${websiteRepo} because the branch does not exist yet`,
                );
                return;
            }

            await this.gitFacade.updateRepository(
                websiteOwner,
                websiteRepo,
                { defaultBranch: targetBranch },
                { userId, providerId: work.gitProvider, workId: work.id },
            );
        } catch (error) {
            this.logger.warn(
                `Failed to set default branch for ${websiteOwner}/${websiteRepo}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    /**
     * Updates an existing website repository based on the original creation method
     * @param work - The work to update
     * @param user - The user performing the update
     * @param options - Optional configuration (branch to use from template)
     */
    async updateRepository(
        work: Work,
        user: User,
        options?: { branch?: string; switchedFrom?: WebsiteTemplateSwitch },
    ): Promise<{
        method: string;
        message: string;
        commitSha?: string;
        branchSync?: BranchSyncSummary;
    }> {
        // Every caller (the API entry point, DeployService, the template
        // auto-update poller) funnels through here, so this is where a kind
        // that provisions no website repository is turned away — before
        // `getWebsiteRepo()` derives `<slug>-website` under an owner that
        // may not be ours and `repositoryExists` goes looking for it.
        assertRepositoryRole(work, 'website');
        // An App Work passes the role check — its `website` role IS its Work
        // Repository, the member's own code — and everything below force-
        // pushes a template over it. Refused here, before any provider call.
        assertNotAppWorkTemplateTarget(work, 'website template sync');

        const workOwner = getWorkOwner(work);
        const websiteOwner = work.getRepoOwner('website');
        const websiteRepo = work.getWebsiteRepo();
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        const branch = options?.branch || template.branch;

        // Check if the target repository exists
        const repositoryExists = await this.gitFacade.repositoryExists(websiteOwner, websiteRepo, {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        });
        if (!repositoryExists) {
            throw new NotFoundException(
                `Website repository '${websiteOwner}/${websiteRepo}' does not exist`,
            );
        }
        await this.assertOwnWebsiteRepository(work, workOwner.id, template, options?.switchedFrom);

        // Get the latest commit SHA from the template branch
        const latestCommit = await this.gitFacade.getLatestCommit(
            template.owner,
            template.repo,
            branch,
            {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        );

        // A content kind's posts and copy are read and checked BEFORE the
        // website is replaced, so content that cannot be rendered fails the
        // update while the website still shows what it showed.
        const siteContent = await this.siteContentRenderer?.prepare(work, user);

        let updateResult: { method: string; message: string; commitSha?: string };

        // Update cascade: try the duplicate method first (clone original,
        // replace remote — fastest and preserves git history); on failure
        // fall back to the template method (clone both, copy files —
        // slower but works when the upstream has diverged in ways
        // duplicate can't reconcile). `updateFork` (defined below) is
        // intentionally NOT in this cascade — fork creation is handled
        // at create time by the website-generator, and re-forking an
        // already-customised work would clobber the user's changes.
        try {
            await this.updateDuplicate(work, user, branch);
            updateResult = {
                method: 'duplicate',
                message: 'Successfully updated using duplicate method',
                commitSha: latestCommit?.sha,
            };
        } catch (error) {
            this.logger.warn(`Duplicate update failed: ${error.message}`);

            try {
                await this.updateTemplate(work, user, branch);
                updateResult = {
                    method: 'create-using-template',
                    message: 'Successfully updated using template method',
                    commitSha: latestCommit?.sha,
                };
            } catch (templateError) {
                this.logger.error(`Template update failed: ${templateError.message}`);
                const reason = templateFailureReason(templateError, template, branch);
                throw new Error(`All update methods failed. Last error: ${reason}`);
            }
        }

        // Sync all branches from template to website repo
        const branchSync = await this.syncAllBranchesFromTemplate(work, user);
        await this.ensureTemplateDefaultBranch(work, workOwner.id);
        // The update replaced the website with the template: put a content
        // kind's generated content back (nothing to do for a directory).
        if (siteContent && !('skipped' in siteContent)) {
            await this.siteContentRenderer.apply(work, user, siteContent);
        }

        return {
            ...updateResult,
            branchSync: branchSync || undefined,
        };
    }

    /**
     * Brings only the deploy workflows of the template into the website, as one commit on top of
     * what the branch holds. For a website whose workflow is older than the platform expects:
     * unlike {@link updateRepository} it keeps every page and every commit of the person, and a
     * push that would drop one is refused by the Git provider.
     *
     * @returns whether a workflow changed.
     */
    async updateDeployWorkflows(
        work: Work,
        user: User,
        update: DeployWorkflowUpdate,
    ): Promise<boolean> {
        assertRepositoryRole(work, 'website');
        assertNotAppWorkTemplateTarget(work, 'deploy workflow update');

        const template = await this.websiteTemplateResolver.resolveForWork(work);
        await this.assertOwnWebsiteRepository(work, getWorkOwner(work).id, template);

        const changed = await this.commitWorkflows(work, user, template, {
            branch: update.branch,
            message: 'chore: update the deploy workflow from the website template',
            write: (templateDir, websiteDir) =>
                copyDeployWorkflows(templateDir, websiteDir, update.workflowFiles),
        });

        const names = changed.join(', ') || 'none, they were up to date';
        this.logger.log(
            `Deploy workflows of ${websiteName(work)}@${update.branch} brought up to date: ${names}`,
        );
        return changed.length > 0;
    }

    /**
     * Gives a website the start file of a hosting provider it was not deployed to before, as one
     * commit on top of what the branch holds. The template's content comes only where nobody's
     * work can be: into a repository nothing was written to, or as a branch the repository lacks.
     */
    async addMissingStartFile(
        work: Work,
        user: User,
        update: DeployWorkflowUpdate,
    ): Promise<StartFileUpdate> {
        assertRepositoryRole(work, 'website');
        assertNotAppWorkTemplateTarget(work, 'deploy start file');

        const template = await this.websiteTemplateResolver.resolveForWork(work);
        await this.assertOwnWebsiteRepository(work, getWorkOwner(work).id, template);

        const isFilled = await this.fillEmptyBranch(work, user, update.branch);
        if (isFilled) {
            return { added: [], isFilled };
        }

        const added = await this.commitWorkflows(work, user, template, {
            branch: update.branch,
            message: 'chore: add the start file of the hosting provider',
            write: (templateDir, websiteDir) =>
                addMissingStartFile(templateDir, websiteDir, update.workflowFiles),
        });
        const names = added.join(', ') || 'none';
        this.logger.log(
            `Start files added to ${websiteName(work)}@${update.branch}, every other file kept: ${names}`,
        );
        // GitHub starts only workflows it finds on the default branch.
        await this.ensureTemplateDefaultBranch(work, getWorkOwner(work).id);
        return { added, isFilled };
    }

    /** The template's content for a branch without any; `false` when the branch is there. */
    private async fillEmptyBranch(work: Work, user: User, branch: string): Promise<boolean> {
        const owner = work.getRepoOwner('website');
        const repo = work.getWebsiteRepo();
        const gitOptions = gitOptionsOf(work);

        const isEmpty = await isEmptyWebsiteRepository(this.gitFacade, owner, repo, gitOptions);
        if (isEmpty) {
            await this.updateRepository(work, user);
            return true;
        }

        const branches = await this.gitFacade.listBranches(owner, repo, gitOptions);
        const isThere = branches.some(({ name }) => name === branch);
        if (isThere) {
            return false;
        }
        await this.branchSyncService.addMissingFromTemplate(work, user);
        await this.ensureTemplateDefaultBranch(work, gitOptions.userId);
        return true;
    }

    /** Writes workflows of the template into the website as one commit; answers the changed files. */
    private async commitWorkflows(
        work: Work,
        user: User,
        template: TemplateCoordinates & { readonly branch: string },
        commit: WorkflowCommit,
    ): Promise<string[]> {
        const committer = work.resolveCommitter(user);
        const website = { owner: work.getRepoOwner('website'), repo: work.getWebsiteRepo() };
        const gitOptions = gitOptionsOf(work);
        return withOwnCheckouts(
            this.gitFacade,
            `work:${work.id}:deploy-workflows`,
            [
                {
                    owner: template.owner,
                    repo: template.repo,
                    branch: template.branch,
                    committer,
                    expectExisting: true,
                },
                { ...website, branch: commit.branch, committer, expectExisting: true },
            ],
            gitOptions,
            async ([templateDir, websiteDir]) => {
                const files = await commit.write(templateDir, websiteDir);
                if (files.length === 0) {
                    return files;
                }
                await this.gitFacade.add(work.gitProvider, websiteDir, files);
                await this.gitFacade.commit(
                    work.gitProvider,
                    websiteDir,
                    commit.message,
                    committer,
                );
                await this.gitFacade.push({ dir: websiteDir }, gitOptions);
                return files;
            },
        );
    }

    /**
     * Refuse, before anything is written, a website repository that is not this Work's: the
     * same rule as the website create (`decideExistingWebsiteRepository`), with no other name
     * to take, since an update replaces the repository the Work names.
     */
    private async assertOwnWebsiteRepository(
        work: Work,
        workOwnerId: string,
        template: TemplateCoordinates,
        switchedFrom?: WebsiteTemplateSwitch,
    ): Promise<void> {
        if (!this.workRepository) {
            return;
        }
        const previous = await this.previousTemplateOf(switchedFrom);
        const reads = new WebsiteRepositoryReads(this.gitFacade, this.workRepository);
        const decision = await reads.decide(work, workOwnerId, template, null, previous);
        if (decision.action === 'reuse') {
            return;
        }
        const target = websiteRepositoryTarget(work);
        if (decision.action === 'refuse') {
            throw websiteRepositoryNotOwnedError(target.fullName, decision.reason);
        }
        if (decision.action === 'shared') {
            throw websiteRepositorySharedError(target.fullName);
        }
        throw websiteRepositoryTakenError(target.fullName);
    }

    /** What the website had before a template switch, for the ownership check; none without a switch. */
    private async previousTemplateOf(
        switchedFrom?: WebsiteTemplateSwitch,
    ): Promise<PreviousWebsiteTemplate | undefined> {
        if (!switchedFrom) {
            return undefined;
        }
        const template = await this.readableTemplate(switchedFrom.fromTemplateId);
        return { template, lastCommit: switchedFrom.lastCommit };
    }

    /** The coordinates of a template, or null when it can no longer be read (retired or removed). */
    private async readableTemplate(templateId: string | null): Promise<TemplateCoordinates | null> {
        try {
            const config = await this.websiteTemplateResolver.resolve(templateId);
            return { owner: config.owner, repo: config.repo };
        } catch {
            this.logger.warn(
                `Previous website template ${templateId} could not be read: only the new template's signs are looked for`,
            );
            return null;
        }
    }

    /** Sync all branches from template to work's website repo */
    async syncAllBranchesFromTemplate(work: Work, user: User): Promise<BranchSyncSummary | null> {
        return this.branchSyncService.syncFromTemplate(work, user);
    }

    /**
     * Checks if an update is available from the template repository
     * @param work - The work to check
     * @returns Information about whether an update is available
     */
    async checkForUpdate(work: Work): Promise<{
        updateAvailable: boolean;
        latestCommit?: string;
        currentCommit?: string;
        branch: string;
        error?: string;
    }> {
        const workOwner = getWorkOwner(work);
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        const branch = getWebsiteTemplateBranch(template, work.websiteTemplateUseBeta);

        const hasCredentials = await this.gitFacade.hasValidCredentials({
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        });

        if (!hasCredentials) {
            return {
                updateAvailable: false,
                branch,
                error: 'Git provider credentials not available',
            };
        }

        const latestCommit = await this.gitFacade.getLatestCommit(
            template.owner,
            template.repo,
            branch,
            {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        );

        if (!latestCommit) {
            return { updateAvailable: false, branch };
        }

        return {
            updateAvailable: latestCommit.sha !== work.websiteTemplateLastCommit,
            latestCommit: latestCommit.sha,
            currentCommit: work.websiteTemplateLastCommit || undefined,
            branch,
        };
    }

    /**
     * Updates a forked repository by pulling from upstream
     */
    private async updateFork(work: Work, user: User): Promise<boolean> {
        const workOwner = getWorkOwner(work);
        const committer = work.resolveCommitter(user);
        const websiteOwner = work.getRepoOwner('website');
        const websiteRepo = work.getWebsiteRepo();
        const template = await this.websiteTemplateResolver.resolveForWork(work);

        try {
            // Clone the target repository
            const targetDir = await this.gitFacade.cloneOrPull(
                {
                    owner: websiteOwner,
                    repo: websiteRepo,
                    committer,
                },
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            // Check if this is actually a fork by looking for upstream remote
            const isActualFork = await this.gitFacade.hasForkRelationship(
                websiteOwner,
                websiteRepo,
                template.owner,
                template.repo,
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            if (!isActualFork) {
                return false; // Not a fork, can't use this method
            }

            // For fork updates, we need to pull from upstream and push
            // This is handled by creating a fresh clone and pushing
            return true;
        } catch (error) {
            this.logger.error(`Fork update failed: ${error.message}`);
            return false;
        }
    }

    /**
     * Updates using duplicate method: clone original, replace remote, push
     */
    private async updateDuplicate(work: Work, user: User, branch?: string): Promise<void> {
        const workOwner = getWorkOwner(work);
        const websiteOwner = work.getRepoOwner('website');
        const websiteRepo = work.getWebsiteRepo();
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        const resolvedBranch = branch || template.branch;
        const gitOptions = {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };

        // The template in a working copy of this update's own: its `origin` is pointed at this
        // Work's website repository below, and every Work on the template clones the same one.
        await withOwnCheckouts(
            this.gitFacade,
            `work:${work.id}:website-update`,
            [
                {
                    owner: template.owner,
                    repo: template.repo,
                    branch: resolvedBranch,
                    committer: work.resolveCommitter(user),
                    expectExisting: true,
                },
            ],
            gitOptions,
            async ([originalDir]) => {
                // Get the target repository URL
                const targetRepoUrl = await this.gitFacade.getCloneUrl(
                    work.gitProvider,
                    websiteOwner,
                    websiteRepo,
                );

                // Remove existing origin and add new one
                await this.gitFacade.switchBranch(work.gitProvider, originalDir, resolvedBranch);
                await this.assertTemplateHasFiles(originalDir, template, resolvedBranch);
                await this.gitFacade.replaceRemote(
                    work.gitProvider,
                    originalDir,
                    'origin',
                    targetRepoUrl,
                );

                // Push to the target repository
                await this.gitFacade.push({ dir: originalDir, force: true }, gitOptions);
            },
        );

        this.logger.log(
            `Successfully updated ${websiteOwner}/${websiteRepo} using duplicate method (branch: ${resolvedBranch})`,
        );
    }

    /**
     * Updates using template method: clone both repos, replace files, commit and push
     */
    private async updateTemplate(work: Work, user: User, branch?: string): Promise<void> {
        const workOwner = getWorkOwner(work);
        const committer = work.resolveCommitter(user);
        const websiteOwner = work.getRepoOwner('website');
        const websiteRepo = work.getWebsiteRepo();
        const template = await this.websiteTemplateResolver.resolveForWork(work);
        const resolvedBranch = branch || template.branch;
        const gitOptions = {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };

        // Clone both repositories, each into a working copy of this update's own
        await withOwnCheckouts(
            this.gitFacade,
            `work:${work.id}:website-update`,
            [
                {
                    owner: template.owner,
                    repo: template.repo,
                    branch: resolvedBranch,
                    committer,
                    expectExisting: true,
                },
                {
                    owner: websiteOwner,
                    repo: websiteRepo,
                    branch: resolvedBranch,
                    committer,
                },
            ],
            gitOptions,
            async ([originalDir, targetDir]) => {
                await this.assertTemplateHasFiles(originalDir, template, resolvedBranch);
                await this.replaceRepositoryFiles(originalDir, targetDir);

                // Include deletions and read the replacement files even if their timestamps
                // and lengths happen to match the website's previous checkout.
                await this.gitFacade.addAll(work.gitProvider, targetDir, {
                    rereadTrackedFiles: true,
                });

                await this.gitFacade.commit(
                    work.gitProvider,
                    targetDir,
                    `Update website from template (${resolvedBranch})`,
                    committer,
                );

                await this.gitFacade.push({ dir: targetDir, force: true }, gitOptions);
            },
        );

        this.logger.log(
            `Successfully updated ${websiteOwner}/${websiteRepo} using template method (branch: ${resolvedBranch})`,
        );
    }

    /**
     * Both methods force-push what the template checkout holds, the template method after deleting
     * every file of the website: a checkout with nothing in it would leave an empty website.
     */
    private async assertTemplateHasFiles(
        templateDir: string,
        template: TemplateRef,
        branch: string,
    ): Promise<void> {
        const hasFiles = await templateCheckoutHasFiles(templateDir);
        if (!hasFiles) {
            throw new Error(
                `The branch '${branch}' of the template ${template.owner}/${template.repo} has no files, so the website was not changed.`,
            );
        }
    }

    /**
     * Makes the files in `targetDir` exactly those in `sourceDir`; `.git` stays as it is in both.
     * The old files go first, so nothing the template deleted or renamed is left over, and no
     * copy is written through a symbolic link the website repository contains.
     */
    private async replaceRepositoryFiles(sourceDir: string, targetDir: string): Promise<void> {
        for (const entry of await fs.readdir(targetDir, { withFileTypes: true })) {
            if (entry.name !== '.git') {
                await fs.rm(path.join(targetDir, entry.name), { recursive: true, force: true });
            }
        }

        await this.copyRepositoryFiles(sourceDir, targetDir);
    }

    /**
     * Copies files from source to destination, excluding .git work
     */
    private async copyRepositoryFiles(sourceDir: string, targetDir: string): Promise<void> {
        const entries = await fs.readdir(sourceDir, { withFileTypes: true });

        for (const entry of entries) {
            if (entry.name === '.git') {
                continue; // Skip .git work
            }

            // Security (symlink escape / path traversal): a malicious template
            // repository (custom templates accept any GitHub URL) can contain a
            // symlink such as `secret -> ../../../../etc/passwd`. `Dirent.isDirectory()`
            // uses lstat semantics and returns false for symlinks, so they would
            // otherwise fall through to `fs.copyFile`, which follows the link by
            // default and copies the host file's CONTENT into the user's website
            // repo (then committed/pushed to GitHub — host-secret exfiltration).
            // Skip symlinks entirely; a freshly cloned website template never
            // relies on intra-repo symlinks for its generated output.
            if (entry.isSymbolicLink?.()) {
                this.logger.warn(
                    `Skipping symbolic link '${entry.name}' in template repository (symlink escape prevention)`,
                );
                continue;
            }

            const sourcePath = path.join(sourceDir, entry.name);
            const targetPath = path.join(targetDir, entry.name);

            if (entry.isDirectory()) {
                await fs.mkdir(targetPath, { recursive: true });
                await this.copyRepositoryFiles(sourcePath, targetPath);
            } else {
                // Copy file
                await fs.copyFile(sourcePath, targetPath);
            }
        }
    }
}
