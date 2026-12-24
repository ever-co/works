import { Injectable, Logger, Optional } from '@nestjs/common';
import type { CreateRepoOptions, GitRepository } from '@ever-works/plugin';
import { GitFacadeService } from '../../facades/git.facade';
import { WorkRepository } from '../../database/repositories/work.repository';
import { BranchSyncService } from './branch-sync.service';
import { WebsiteRepositoryCreationMethod } from '../../items-generator/dto/create-items-generator.dto';
import { Work } from '../../entities/work.entity';
import { User } from '../../entities/user.entity';
import { getWorkOwner } from '../../utils/work.utils';
import * as fs from 'node:fs/promises';
import { cloneFreshRepository } from '../../utils/fresh-repository-clone.utils';
import { assertCreatedRepositoryTarget } from '../../utils/git-repository.utils';
import { withOwnCheckouts } from '../../utils/own-checkout.utils';
import { throwIfGenerationCancelled } from '../../utils/generation-cancellation.utils';
import { WebsiteTemplateResolverService } from './website-template-resolver.service';
import { WebsiteUpdateService } from './website-update.service';
import { assertNotAppWorkTemplateTarget } from '../../works/repository-work-guard';
import {
    SiteContentWebsiteRendererService,
    type SiteContentRenderPlan,
    type SiteContentSkipReason,
} from '../site-content/site-content-website-renderer.service';
import {
    GITHUB_REPOSITORY_ID,
    provenRecordedId,
    recordedWebsiteRepositoryId,
    uniqueWebsiteRepositoryName,
    websiteRepositoryCheckFailedError,
    websiteRepositoryNotOwnedError,
    websiteRepositoryRenamedError,
    websiteRepositorySharedError,
    websiteRepositoryTakenError,
    websiteRepositoryTarget,
    type WebsiteRepositoryTarget,
} from '../../works/website-repository-ownership';
import { WebsiteRepositoryReads, type TemplateCoordinates } from './website-repository-reads';

type WebsiteGenerationOptions = {
    signal?: AbortSignal;
    /** Hears each sentence the run's warnings should carry (a file of the website left as it is). */
    onWarning?: (warning: string) => void;
};

/**
 * What the website step found. `fresh`: this run created the website repository, or found it
 * without a single branch, so it gets the full setup. `existing`: it already holds branches, the
 * person's own work among them, so the template is never force-pushed over it here.
 */
type WebsiteRepositoryFound = 'fresh' | 'existing';

/** What `SiteContentWebsiteRendererService.prepare` answered, or nothing without a renderer. */
type PreparedSiteContent = SiteContentRenderPlan | { skipped: SiteContentSkipReason } | undefined;

/**
 * The website repository a create call answered, and whether that call made it. `empty`: it
 * was found holding nothing of anybody yet (GitHub's first README at most), so it is set up as
 * a repository the run made.
 */
interface OwnWebsiteRepository {
    repository: GitRepository;
    created: boolean;
    empty?: boolean;
}

/** What a website create may ask for besides the name. */
type WebsiteCreateRequest = Pick<CreateRepoOptions, 'createOverForwardedName'>;

/** One create call for the website repository under `name`. */
type WebsiteCreate = (
    name: string,
    request?: WebsiteCreateRequest,
) => Promise<GitRepository | null>;

/** A create's answer once checked against the name asked for. */
interface WebsiteCreateAnswer {
    repository: GitRepository;
    /** The website this Work recorded, found under the new name the person gave it on GitHub. */
    followed: boolean;
    /** The name only leads on to a repository renamed away from it: the website takes its unique name. */
    uniqueName?: boolean;
}

/**
 * One run's website step. `madeRepository` survives the fallback from create-using-template to
 * duplicate: the second create finds the repository the first one made, and that repository is
 * still this run's to set up.
 */
interface WebsiteSetupRun {
    madeRepository: boolean;
}

/** A create that found a repository GitHub forwards the asked name to (renamed or moved). */
function isForwardedAnswer(repository: GitRepository): boolean {
    const found = !repository.id;
    return found && repository.movedFrom !== undefined;
}

/** A create's answer under the very name asked for (a wrong account throws). */
function checkedAnswer(
    repository: GitRepository,
    owner: string,
    name: string,
): WebsiteCreateAnswer {
    const checked = assertCreatedRepositoryTarget(repository, owner, name, 'Website repository');
    return { repository: checked, followed: false };
}

@Injectable()
export class WebsiteGeneratorService {
    private readonly logger = new Logger(WebsiteGeneratorService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly branchSyncService: BranchSyncService,
        private readonly websiteTemplateResolver: WebsiteTemplateResolverService,
        // Kind-aware generation: renders a content kind's posts and copy into
        // the template after each sync. @Optional() and appended last so
        // existing positional constructions keep working.
        @Optional() private readonly siteContentRenderer?: SiteContentWebsiteRendererService,
        // Website repository ownership: records the website repository a create of this Work
        // MADE, and lists the other Works naming one a create FOUND. @Optional() and appended
        // last for the same positional constructions; unbound, nothing is recorded and no other
        // Work is seen (a found repository is then reused as before).
        @Optional() private readonly workRepository?: WorkRepository,
        // The documented update path a later run takes when "Update automatically" is on.
        // @Optional() and appended last for the same positional constructions; unbound, a later
        // run leaves the website repository as it is.
        @Optional() private readonly websiteUpdate?: WebsiteUpdateService,
    ) {}

    private async waitForTargetRepository(
        work: Work,
        user: User,
        owner: string,
        repo: string,
        options: WebsiteGenerationOptions = {},
    ) {
        throwIfGenerationCancelled(options.signal);

        const workOwner = getWorkOwner(work);
        const committer = work.resolveCommitter(user);

        const repoDir = await cloneFreshRepository(
            this.gitFacade,
            {
                owner,
                repo,
                committer,
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
            this.logger,
        );
        throwIfGenerationCancelled(options.signal);

        await fs.rm(repoDir, { recursive: true, force: true }).catch(() => {});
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

    private async duplicate(
        work: Work,
        user: User,
        options: WebsiteGenerationOptions,
        run: WebsiteSetupRun,
    ): Promise<WebsiteRepositoryFound> {
        throwIfGenerationCancelled(options.signal);

        const workOwner = getWorkOwner(work);
        const committer = work.resolveCommitter(user);
        const template = await this.websiteTemplateResolver.resolveForWork(work);

        await this.cleanup(work);
        throwIfGenerationCancelled(options.signal);

        // Clone the template repo into a working copy of this run's own: its `origin` is pointed at
        // this Work's website repository below, and every Work on the template clones the same one.
        const gitOptions = {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };
        const found = await withOwnCheckouts(
            this.gitFacade,
            `work:${work.id}:website-create`,
            [
                {
                    owner: template.owner,
                    repo: template.repo,
                    branch: template.branch,
                    committer,
                },
            ],
            gitOptions,
            async ([templateDir]): Promise<WebsiteRepositoryFound> => {
                throwIfGenerationCancelled(options.signal);

                // Create target repo — or reuse it only when it is this Work's (see createOwnWebsiteRepository)
                const websiteOwner = work.getRepoOwner('website');
                const ownRepository = await this.createOwnWebsiteRepository(
                    work,
                    workOwner.id,
                    template,
                    (name, request) =>
                        this.gitFacade.createRepository(
                            {
                                name,
                                description: `Website for ${work.name}`,
                                organization: work.organization ? websiteOwner : undefined,
                                isPrivate: true,
                                ...request,
                            },
                            gitOptions,
                        ),
                );
                if (!ownRepository) {
                    throw new Error(
                        `Website repository ${websiteOwner}/${work.getWebsiteRepo()} was not created`,
                    );
                }
                const fresh = await this.isFreshWebsiteRepository(
                    work,
                    workOwner.id,
                    ownRepository,
                    run,
                );
                if (!fresh) {
                    return 'existing';
                }
                const websiteRepository = ownRepository.repository;

                await this.waitForTargetRepository(
                    work,
                    user,
                    websiteRepository.owner,
                    websiteRepository.name,
                    options,
                );
                throwIfGenerationCancelled(options.signal);

                // Push template to target repo
                const targetCloneUrl = await this.gitFacade.getCloneUrl(
                    work.gitProvider,
                    websiteRepository.owner,
                    websiteRepository.name,
                );
                throwIfGenerationCancelled(options.signal);

                // Remove origin and add new one pointing to target
                await this.gitFacade.replaceRemote(
                    work.gitProvider,
                    templateDir,
                    'origin',
                    targetCloneUrl,
                );

                // Push to target: a repository made now, or one without a branch, has nothing to lose.
                await this.gitFacade.push({ dir: templateDir, force: true }, gitOptions);
                return 'fresh';
            },
        );
        if (found === 'existing') {
            return found;
        }
        throwIfGenerationCancelled(options.signal);

        await this.ensureTemplateDefaultBranch(work, workOwner.id);
        return found;
    }

    private async createUsingTemplate(
        work: Work,
        user: User,
        options: WebsiteGenerationOptions,
        run: WebsiteSetupRun,
    ): Promise<WebsiteRepositoryFound> {
        throwIfGenerationCancelled(options.signal);

        const workOwner = getWorkOwner(work);
        const websiteOwner = work.getRepoOwner('website');
        const template = await this.websiteTemplateResolver.resolveForWork(work);

        const ownRepository = await this.createOwnWebsiteRepository(
            work,
            workOwner.id,
            template,
            (name, request) =>
                this.gitFacade.createRepositoryFromTemplate(
                    template.owner,
                    template.repo,
                    {
                        name,
                        organization: work.organization ? websiteOwner : undefined,
                        isPrivate: true,
                        ...request,
                    },
                    {
                        userId: workOwner.id,
                        providerId: work.gitProvider,
                        workId: work.id,
                    },
                ),
        );
        throwIfGenerationCancelled(options.signal);

        if (!ownRepository) {
            return 'fresh';
        }
        const fresh = await this.isFreshWebsiteRepository(work, workOwner.id, ownRepository, run);
        if (!fresh) {
            return 'existing';
        }
        if (!ownRepository.created) {
            // Found without a branch: the provider generated nothing into it, so the template is
            // pushed as a duplicate would.
            return this.duplicate(work, user, options, run);
        }
        await this.waitForTargetRepository(
            work,
            user,
            ownRepository.repository.owner,
            ownRepository.repository.name,
            options,
        );
        return 'fresh';
    }

    /**
     * Whether the website setup may lay the template over the repository a create answered: it
     * made it, or it holds no branch yet. A branch list that fails stops the run: read as "no
     * branch", it would let the template replace every branch the repository has.
     */
    private async isFreshWebsiteRepository(
        work: Work,
        workOwnerId: string,
        ownRepository: OwnWebsiteRepository,
        run: WebsiteSetupRun,
    ): Promise<boolean> {
        const setUpAsNew = ownRepository.created || ownRepository.empty === true;
        if (setUpAsNew) {
            run.madeRepository = true;
            return true;
        }
        if (run.madeRepository) {
            return true;
        }
        const { owner, name } = ownRepository.repository;
        const branches = await this.gitFacade.listBranches(owner, name, {
            userId: workOwnerId,
            providerId: work.gitProvider,
            workId: work.id,
        });
        return branches.length === 0;
    }

    /**
     * Run a create call for the Work's website repository and answer the repository to push
     * into, or refuse before anything is pushed (`works/website-repository-ownership.ts`).
     *
     * A website repository name is derived from the slug, a slug is unique per account only,
     * and managed storage keeps every account's repositories — of every environment — in one
     * org: the provider's create hands back an existing repository of the same name, and the
     * template is then force-pushed over it. So:
     *
     *   - a website this Work recorded is read by its GitHub id first, wherever it lives now
     *     (`readRecordedWebsite`), and only otherwise created;
     *   - an answer WITH an id means this call made the repository: it is recorded on the Work
     *     (the only record the Work delete accepts);
     *   - an answer WITHOUT an id means it already existed: reused only when it is provably
     *     this Work's, when it is empty, or, for a Work from before the record, when no other
     *     Work names it and it shows it is this Work's website;
     *   - a reserved name (managed storage) another repository already carries, or an imported
     *     Work's name taken by somebody's own repository, is never reused: the website takes
     *     this Work's `-<shortId>` name instead, once, as a data repository does on a name
     *     collision (`EverWorksGitProvider.createRepository`). A Work made in the app has no
     *     other name to take and is refused;
     *   - a check that gets no answer fails the run before anything is pushed: the repository
     *     is then neither missing nor free.
     */
    private async createOwnWebsiteRepository(
        work: Work,
        workOwnerId: string,
        template: TemplateCoordinates,
        create: WebsiteCreate,
    ): Promise<OwnWebsiteRepository | null> {
        const target = websiteRepositoryTarget(work);
        const recorded = await this.readRecordedWebsite(work, workOwnerId, target);
        if (recorded) {
            return { repository: recorded, created: false };
        }
        const answer = await this.createAndCheckTarget(
            work,
            workOwnerId,
            create,
            target.owner,
            target.repo,
        );
        if (!answer) {
            // No repository answered: nothing will be pushed, the caller handles it as before.
            return null;
        }
        const found = answer.repository;
        if (answer.followed) {
            return { repository: found, created: false };
        }
        if (answer.uniqueName) {
            return this.createUnderUniqueName(work, workOwnerId, create, target);
        }
        if (found.id) {
            await this.recordWebsiteRepository(work, found, false);
            return { repository: found, created: true };
        }

        const decision = await this.repositoryReads.decide(work, workOwnerId, template, found);
        if (decision.action === 'reuse') {
            if (!decision.proven) {
                this.logger.warn(
                    `Work ${work.id}: website repository ${target.fullName}: ${decision.note}`,
                );
            }
            return { repository: found, created: false, empty: decision.empty === true };
        }
        if (decision.action === 'refuse') {
            throw websiteRepositoryNotOwnedError(target.fullName, decision.reason);
        }
        if (decision.action === 'shared') {
            throw websiteRepositorySharedError(target.fullName);
        }
        if (decision.action === 'taken') {
            throw websiteRepositoryTakenError(target.fullName);
        }

        // `rename`: the reserved name is taken by a repository this Work did not make.
        return this.createUnderUniqueName(work, workOwnerId, create, target);
    }

    /**
     * Create the website under this Work's `-<shortId>` name, as a data repository does on a
     * name collision; only an imported Work can carry it. A unique name this Work already made
     * and recorded is pointed back at instead.
     */
    private async createUnderUniqueName(
        work: Work,
        workOwnerId: string,
        create: WebsiteCreate,
        target: WebsiteRepositoryTarget,
    ): Promise<OwnWebsiteRepository> {
        const fallback = uniqueWebsiteRepositoryName(target.repo, work.id);
        if (!work.sourceRepository || target.repo.toLowerCase().endsWith(fallback.slice(-8))) {
            throw websiteRepositoryNotOwnedError(
                target.fullName,
                'it already exists and this Work did not create it',
            );
        }
        const madeAnswer = await this.createAndCheckTarget(
            work,
            workOwnerId,
            create,
            target.owner,
            fallback,
        );
        const made = madeAnswer?.repository;
        if (madeAnswer?.followed) {
            return { repository: madeAnswer.repository, created: false };
        }
        if (made && !made.id) {
            const recordedId = await this.recordedIdOf(work, workOwnerId, made);
            if (recordedId) {
                // This Work made it on an earlier run and recorded it: point the role back at it.
                await this.recordWebsiteRepository(work, { ...made, id: recordedId }, true);
                return { repository: made, created: false };
            }
        }
        if (!made?.id) {
            throw websiteRepositoryNotOwnedError(
                `${target.owner}/${fallback}`,
                `${target.repo} and ${fallback} both already exist, and this Work created neither`,
            );
        }
        this.logger.warn(
            `Work ${work.id}: website repository ${target.fullName} already exists and is not this Work's; created ${made.fullName} instead`,
        );
        await this.recordWebsiteRepository(work, made, true);
        return { repository: made, created: true };
    }

    /**
     * One create call, its answer checked against the name asked for. GitHub forwards the old
     * name of a repository renamed or moved away from it, so a create can answer that repository
     * instead (`decideForwardedWebsiteName`): this Work's recorded website is followed to its new
     * name; another Work's website name, or a Work whose own website may have been renamed away,
     * stops; an imported Work otherwise takes its unique name as for a taken one, and a Work made
     * in the app makes its website under the name left free. Any other answer under another name
     * throws as before (a wrong account).
     */
    private async createAndCheckTarget(
        work: Work,
        workOwnerId: string,
        create: WebsiteCreate,
        owner: string,
        name: string,
    ): Promise<WebsiteCreateAnswer | null> {
        const repository = await create(name);
        if (!repository) {
            return null;
        }
        if (!isForwardedAnswer(repository)) {
            return checkedAnswer(repository, owner, name);
        }
        const target = { owner, repo: name, fullName: `${owner}/${name}` };
        const decision = await this.repositoryReads.decideForwarded(
            work,
            workOwnerId,
            target,
            repository.fullName,
        );
        if (decision.action === 'refuse') {
            throw websiteRepositoryNotOwnedError(target.fullName, decision.reason);
        }
        if (decision.action === 'follow') {
            await this.followRenamedWebsite(work, repository, decision.id);
            return { repository, followed: true };
        }
        if (decision.action === 'rename') {
            return { repository, followed: false, uniqueName: true };
        }
        if (decision.action === 'shared') {
            throw websiteRepositorySharedError(target.fullName);
        }
        if (decision.action === 'renameBack') {
            throw websiteRepositoryRenamedError(target.fullName, decision.reason);
        }
        this.logger.warn(
            `Work ${work.id}: GitHub leads ${target.fullName} on to ${repository.fullName}, which is not this Work's website; making ${target.fullName}`,
        );
        const made = await create(name, { createOverForwardedName: true });
        if (!made) {
            return null;
        }
        if (isForwardedAnswer(made)) {
            throw websiteRepositoryNotOwnedError(
                target.fullName,
                `GitHub still leads that name on to ${made.fullName}`,
            );
        }
        return checkedAnswer(made, owner, name);
    }

    /**
     * The website this Work recorded for the name it resolves to, read by its GitHub id before
     * any create: a create asks under the Work's own account or organization, where a website
     * moved to another account (renamed in the move, or with its account renamed) no longer is.
     * Found under another name, it is followed there. `null` without a record, or when GitHub
     * answers another repository or none: the create decides then.
     */
    private async readRecordedWebsite(
        work: Work,
        workOwnerId: string,
        target: WebsiteRepositoryTarget,
    ): Promise<GitRepository | null> {
        const recordedId = recordedWebsiteRepositoryId(work);
        if (!recordedId) {
            return null;
        }
        const reads = this.repositoryReads.ownership(work, workOwnerId);
        const identity = await this.readOrStop(target, () =>
            reads.identity(target.owner, target.repo),
        );
        if (!identity) {
            return null;
        }
        if (identity.id !== recordedId) {
            return null;
        }
        // Read through the same name and credential as the id, so it answers the same repository.
        const repository = await this.readOrStop(target, () =>
            this.gitFacade.getRepository(target.owner, target.repo, {
                userId: workOwnerId,
                providerId: work.gitProvider,
                workId: work.id,
            }),
        );
        if (!repository) {
            return null;
        }
        const moved = identity.fullName.toLowerCase() !== target.fullName.toLowerCase();
        if (moved) {
            await this.followRenamedWebsite(work, repository, recordedId);
        }
        return repository;
    }

    /** A read about the website repository; one without an answer stops the run before any write. */
    private async readOrStop<T>(
        target: WebsiteRepositoryTarget,
        read: () => Promise<T>,
    ): Promise<T> {
        try {
            return await read();
        } catch (error) {
            throw websiteRepositoryCheckFailedError(target.fullName, error);
        }
    }

    /**
     * Record the new name of the website this Work made, renamed or moved on GitHub, and point
     * the Work's `website` role at it. A Work made in the app keeps that name in its slug, with
     * no role to point: it goes on through GitHub's forwarding under the name it recorded.
     */
    private async followRenamedWebsite(
        work: Work,
        repository: GitRepository,
        id: string,
    ): Promise<void> {
        if (!work.sourceRepository) {
            this.logger.warn(
                `Work ${work.id}: website repository ${work.websiteRepositoryFullName} is now ${repository.fullName} on GitHub; written through GitHub's forwarding`,
            );
            return;
        }
        await this.recordWebsiteRepository(work, { ...repository, id }, true);
    }

    /**
     * The GitHub id this Work recorded for `repository` when GitHub still answers that id for
     * that name; `null` otherwise. A read without an answer stops the run.
     */
    private async recordedIdOf(
        work: Work,
        workOwnerId: string,
        repository: GitRepository,
    ): Promise<string | null> {
        const target = {
            owner: repository.owner,
            repo: repository.name,
            fullName: `${repository.owner}/${repository.name}`,
        };
        try {
            return await provenRecordedId(
                work,
                target,
                this.repositoryReads.ownership(work, workOwnerId),
            );
        } catch (error) {
            throw websiteRepositoryCheckFailedError(target.fullName, error);
        }
    }

    /** Built on use: the Work store is optional in the constructor. */
    private get repositoryReads(): WebsiteRepositoryReads {
        return new WebsiteRepositoryReads(this.gitFacade, this.workRepository);
    }

    /**
     * Record the website repository a create of this Work MADE (its full name and GitHub id),
     * in memory too, so the rest of this run and the Work delete resolve the same repository.
     * `moveRole` also points the Work's `website` role at it (the reserved name was taken).
     */
    private async recordWebsiteRepository(
        work: Work,
        repository: GitRepository,
        moveRole: boolean,
    ): Promise<void> {
        const id = (repository.id ?? '').trim();
        if (!GITHUB_REPOSITORY_ID.test(id)) {
            this.logger.warn(
                `Work ${work.id}: website repository ${repository.fullName} was created without a GitHub id; nothing recorded, so the Work delete keeps it`,
            );
            return;
        }
        const patch: Partial<Work> = {
            websiteRepositoryFullName: `${repository.owner}/${repository.name}`,
            websiteRepositoryId: id,
        };
        if (moveRole) {
            // Read again: the run may have changed the source record since `work` was loaded.
            const current = this.workRepository
                ? await this.workRepository.findById(work.id)
                : null;
            const source = current?.sourceRepository ?? work.sourceRepository;
            if (source) {
                patch.sourceRepository = {
                    ...source,
                    relatedRepositories: {
                        ...source.relatedRepositories,
                        website: { owner: repository.owner, repo: repository.name },
                    },
                };
            }
        }
        Object.assign(work, patch);
        if (!this.workRepository) {
            this.logger.warn(
                `Work ${work.id}: website repository ${repository.fullName} not recorded (no Work repository bound)`,
            );
            return;
        }
        await this.workRepository.update(work.id, patch);
    }

    /** The reads the ownership decisions make, with the credential this Work's git calls use. */

    async initialize(
        work: Work,
        user: User,
        operation: WebsiteRepositoryCreationMethod = WebsiteRepositoryCreationMethod.DUPLICATE,
        options: WebsiteGenerationOptions = {},
    ) {
        // An App Work's `website` role IS its Work Repository. `createRepository`
        // hands back that EXISTING repository, so every method below would
        // force-push the template over the member's code and the branch sync
        // would delete its other branches. Refused before anything runs.
        assertNotAppWorkTemplateTarget(work, 'website repository setup');

        const workOwner = getWorkOwner(work);

        // A content kind's posts and copy are read and checked BEFORE the
        // website is reset to its template, so content that cannot be rendered
        // fails the run while the website still shows what it showed.
        const siteContent = await this.siteContentRenderer?.prepare(work, user, {
            signal: options.signal,
        });

        throwIfGenerationCancelled(options.signal);

        const found = await this.provision(work, user, operation, options);
        throwIfGenerationCancelled(options.signal);
        if (found === 'existing') {
            await this.keepExistingWebsite(work, user, siteContent, options);
            return;
        }

        await this.syncAllBranchesFromTemplate(work, user, true);
        throwIfGenerationCancelled(options.signal);
        await this.ensureTemplateDefaultBranch(work, workOwner.id);
        // The sync just reset the website to its template: put a content
        // kind's generated content back (nothing to do for a directory).
        await this.applySiteContent(work, user, siteContent, options);
    }

    /** Create the website repository, or find it, and push the template into it when it is fresh. */
    private async provision(
        work: Work,
        user: User,
        operation: WebsiteRepositoryCreationMethod,
        options: WebsiteGenerationOptions,
    ): Promise<WebsiteRepositoryFound> {
        const run: WebsiteSetupRun = { madeRepository: false };
        if (operation !== WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE) {
            return this.duplicate(work, user, options, run);
        }
        try {
            return await this.createUsingTemplate(work, user, options, run);
        } catch {
            throwIfGenerationCancelled(options.signal);
            return this.duplicate(work, user, options, run);
        }
    }

    /**
     * A later run on a website repository that already holds branches. The full setup would
     * force-push the template over `main`, `stage` and `develop` and delete every other branch,
     * so it never runs here. With "Update automatically" on, the run takes the update path the
     * person asked for (the template on those three branches, no other branch deleted); with it
     * off, nothing is pushed over the repository: only a template branch it lacks is added (a
     * first run that stopped half way). A content kind's posts are still rendered, on top of what
     * the repository holds.
     */
    private async keepExistingWebsite(
        work: Work,
        user: User,
        siteContent: PreparedSiteContent,
        options: WebsiteGenerationOptions,
    ): Promise<void> {
        const updatesWanted = work.websiteTemplateAutoUpdate === true;
        if (updatesWanted && this.websiteUpdate) {
            // The update renders a content kind's posts itself, after the template.
            await this.websiteUpdate.updateRepository(work, user);
            return;
        }
        if (updatesWanted) {
            this.logger.warn(
                `Work ${work.id}: no website update path bound; the website repository is left as it is`,
            );
        }
        const added = await this.branchSyncService.addMissingFromTemplate(work, user);
        if (added.errors > 0) {
            this.logger.warn(
                `Work ${work.id}: ${added.errors} template branch(es) missing from the website repository could not be added`,
            );
        }
        throwIfGenerationCancelled(options.signal);
        // Not reset first: a site config its owner changed or moved is left as it is.
        await this.applySiteContent(work, user, siteContent, options, true);
    }

    private async applySiteContent(
        work: Work,
        user: User,
        siteContent: PreparedSiteContent,
        options: WebsiteGenerationOptions,
        leaveUnreadableSiteConfig = false,
    ): Promise<void> {
        if (!siteContent || 'skipped' in siteContent) {
            return;
        }
        const result = await this.siteContentRenderer.apply(work, user, siteContent, {
            signal: options.signal,
            leaveUnreadableSiteConfig,
        });
        const left = result.rendered && result.siteConfigLeft;
        if (left) {
            this.logger.warn(`Work ${work.id}: ${left}`);
            options.onWarning?.(left);
        }
    }

    /** Sync all branches from template to work's website repo */
    async syncAllBranchesFromTemplate(work: Work, user: User, cleanupExtraBranches = false) {
        return this.branchSyncService.syncFromTemplate(work, user, cleanupExtraBranches);
    }

    /**
     * Delete the repository the Work's `website` role resolves to, UNCONDITIONALLY.
     *
     * Precondition: the caller has proven the repository is this Work's. The name is derived
     * from the slug and, on managed storage, every account's repositories share one org and
     * this call uses the platform token, so the same name can be another Work's. The only
     * caller, `WorkLifecycleService.deleteWork`, runs `websiteRepositoryRemoval` first
     * (`works/website-repository-ownership.ts`: recorded id, no other Work naming it, GitHub
     * answering that id under that name). A new caller must make the same check.
     */
    async removeRepository(work: Work, _user: User): Promise<void> {
        const workOwner = getWorkOwner(work);

        await this.gitFacade.deleteRepository(work.getRepoOwner('website'), work.getWebsiteRepo(), {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        });
    }

    public async cleanup(work: Work) {
        const dataDir = await this.gitFacade.getLocalDir(
            work.gitProvider,
            work.getRepoOwner('website'),
            work.getWebsiteRepo(),
        );

        return fs.rm(dataDir, { recursive: true, force: true });
    }
}
