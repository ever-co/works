import { isDeepStrictEqual } from 'node:util';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { GitFacadeService, type GitFacadeOptions } from '../facades/git.facade';
import { Work } from '../entities/work.entity';
import { User } from '../entities/user.entity';
import { DataRepository, IDataConfig } from '../generators/data-generator/data-repository';
import { slugifyOrHash, slugifyText, trimEdgeChars } from '../utils/text.utils';
import { ScreenshotFacadeService } from '../facades/screenshot.facade';
import type { ItemData, MutableItemData } from '@ever-works/contracts';
import type { GitCommitter } from '@ever-works/plugin';
import {
    SubmitItemDto,
    SubmitItemResponseDto,
    RemoveItemDto,
    RemoveItemResponseDto,
    UpdateItemDto,
} from './dto';
import { format } from 'date-fns';
import { config as appConfig } from '../config';
import { PullRequestGateService } from '../policy/pull-request-gate.service';
import { canPushAgainAfterPull } from '../utils/git-push.utils';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../utils/shared-checkout.utils';
import { getErrorMessage } from '../utils/error.util';
import { tagsAfterEdit } from './item-tags';

const MAX_SLUG_VARIANTS = 100;

/** Pushes of a new item in all, when the one before was refused because somebody pushed after the pull. */
const PUSH_ATTEMPTS = 2;

/** A new item and what writing, committing and pushing it from the data repository's checkout takes. */
type ItemPublication = {
    provider: string;
    owner: string;
    repo: string;
    dir: string;
    data: DataRepository;
    item: MutableItemData;
    replaceExisting: boolean;
    /**
     * Who writes the default settings file of a repository without one, so that it goes out with
     * the item as when the whole checkout was staged.
     */
    settingsFile: SettingsFileWriter;
    committer: GitCommitter;
    gitOptions: GitFacadeOptions;
};

/** The settings of a data repository, and whether reading them wrote the default settings file. */
type DataSettings = { config: IDataConfig | null; writesFile: boolean };

/**
 * Who writes the default settings file into the item's commit: nobody, when the repository has
 * settings; the reading of the settings, for the first try; the item itself on a later try, and
 * only when the file is missing then, since a take back or a pull removed it.
 */
type SettingsFileWriter = 'nobody' | 'reading' | 'item when missing';

function settingsFileWriterOf(settings: DataSettings): SettingsFileWriter {
    if (settings.writesFile) {
        return 'reading';
    }
    return 'nobody';
}

/** The item as written, under the slug it got. */
type WrittenItem = { item: MutableItemData; replaced: boolean };

/**
 * Where one try to publish an item left the checkout: the commit it started from, the branch it
 * committed on, the files and folders it wrote, from the root of the repository, and the commit
 * once it was made.
 */
type ItemCommit = {
    anchor: string | null;
    branch: string | null;
    touched: string[];
    sha: string | null;
    written: WrittenItem | null;
};

/**
 * Where the commit of a try whose push failed stands once it is taken back: `taken back` when the
 * checkout is where the try started; `built on` when somebody committed on top of it in the copy, a
 * reader's pull included, so it can only go out with their commit; `gone` when the copy no longer
 * holds it; `left` when that could not be told or the checkout could not be set back.
 */
type CommitStanding = 'taken back' | 'built on' | 'gone' | 'left';

/** An address without the differences that never lead to another page. */
function comparableUrl(value: string | undefined): string {
    const url = value?.trim() ?? '';
    if (!URL.canParse(url)) {
        return url;
    }
    return trimEdgeChars(new URL(url).href, '', '/');
}

function contentOf(item: ItemData & { updated_at?: string }): unknown {
    const { slug: _slug, updated_at: _updatedAt, ...content } = item;
    return JSON.parse(JSON.stringify(content));
}

/** One name from one source is one item. Without a source only the whole content can tell. */
function isSameItem(existing: ItemData, sent: ItemData): boolean {
    const existingName = String(existing.name ?? '').trim();
    if (existingName !== sent.name.trim()) {
        return false;
    }

    const existingUrl = comparableUrl(existing.source_url);
    const sentUrl = comparableUrl(sent.source_url);
    if (existingUrl || sentUrl) {
        return existingUrl === sentUrl;
    }
    return isDeepStrictEqual(contentOf(existing), contentOf(sent));
}

/**
 * Whether the item goes straight to the default branch rather than as a pull request.
 * If create_pull_request is explicitly true, always create PR (no auto-merge)
 * If create_pull_request is false/undefined and (pay_and_publish_now OR autoapproval), commit directly
 */
function publishesDirectly(submitItemDto: SubmitItemDto, config: IDataConfig | null): boolean {
    const forceCreatePR = submitItemDto.create_pull_request === true;
    if (forceCreatePR) {
        return false;
    }
    const autoApproved = config?.autoapproval === true;
    return Boolean(submitItemDto.pay_and_publish_now) || autoApproved;
}

@Injectable()
export class ItemSubmissionService {
    private readonly logger = new Logger(ItemSubmissionService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly screenshotFacade: ScreenshotFacadeService,
        // Quality gates (audit W3 M3) — "a red check opens no PR" applies to
        // every PR the platform opens, not just the worker's. @Optional() and
        // APPENDED LAST so existing positional constructions keep working;
        // when absent the gate is treated as `off`, i.e. exactly the
        // pre-gate behaviour.
        @Optional() private readonly prGate?: PullRequestGateService,
    ) {}

    /**
     * Ask the Work's checks policy whether this submission may open a PR.
     *
     * Returns `null` when the PR is allowed (the overwhelmingly common
     * case — `checksPolicy` defaults to `off`), or the caller-facing error
     * response when the gate withheld it. The branch has already been
     * committed and pushed at this point, so the message says so: the work
     * is not lost, it just is not in review.
     */
    private async withheldByGate(
        work: Work,
        cwd: string,
        branchName: string | null,
    ): Promise<string | null> {
        if (!this.prGate) return null;
        const decision = await this.prGate.evaluate({
            work,
            cwd,
            context: `item-submission work=${work.id}`,
        });
        if (decision.allowed) return null;
        return (
            `No pull request was opened: the Work's quality gate is '${decision.gateStatus}'. ` +
            `${decision.reason ?? ''} The changes are committed` +
            `${branchName ? ` on branch \`${branchName}\`` : ''} — fix the failing checks (or ` +
            `change the Work's checks policy) and try again.`
        );
    }

    /**
     * Write a new item and answer the slug it got. An item that has the slug already is left as it
     * is, and the new one gets the next free number. The same item, sent again, keeps its place,
     * and so does every item when the caller asked to replace the one that is there.
     */
    private async writeToOwnSlug(
        data: DataRepository,
        item: MutableItemData,
        replaceExisting: boolean,
    ): Promise<{ slug: string; replaced: boolean }> {
        const askedFor = slugifyText(item.slug ?? '');
        const isUsable = replaceExisting ? askedFor !== '' : /[a-z0-9]/.test(askedFor);
        const slug = isUsable ? askedFor : slugifyOrHash(item.name, 'item');

        let candidate = slug;
        for (let variant = 2; variant <= MAX_SLUG_VARIANTS; variant += 1) {
            if (await data.writeNewItem({ ...item, slug: candidate })) {
                return { slug: candidate, replaced: false };
            }
            if (replaceExisting) {
                return { slug: candidate, replaced: true };
            }
            const existing = await data.getItem(candidate).catch(() => null);
            if (existing && isSameItem(existing, item)) {
                return { slug: candidate, replaced: true };
            }
            candidate = `${slug}-${variant}`;
        }
        throw new Error(`Too many items share the slug "${slug}"`);
    }

    /**
     * Commit the item on the default branch and push it. A push refused because somebody pushed
     * after the pull, or because the branch moved while the push was on its way, gets their commits
     * pulled in and is tried once more, with the slug chosen again, so an item that took the same
     * slug meanwhile keeps it. A commit whose push fails for good is taken back: the next push from
     * this checkout would otherwise publish an item the person was told had failed. A commit that
     * somebody built on in the copy cannot be taken back without theirs: it is pushed once more as it
     * is, after a pull.
     */
    private async publishOnDefaultBranch(publication: ItemPublication): Promise<WrittenItem> {
        for (let attempt = 1; ; attempt += 1) {
            const anchor = await this.gitFacade.resolveRef(
                publication.provider,
                publication.dir,
                'HEAD',
            );
            const branch = await this.gitFacade.getCurrentBranch(
                publication.provider,
                publication.dir,
            );
            const made: ItemCommit = { anchor, branch, touched: [], sha: null, written: null };
            try {
                return await this.commitAndPushItem(publication, made);
            } catch (error) {
                const standing = await this.takeBackCommit(publication, made);
                const hasAttemptLeft = attempt < PUSH_ATTEMPTS;
                const isMendedByPull = canPushAgainAfterPull(error);
                const mayTryAgain = hasAttemptLeft && isMendedByPull;
                const isLeft = standing === 'left';
                if (!mayTryAgain || isLeft) {
                    throw error;
                }
                const isBuiltOn = standing === 'built on';
                if (isBuiltOn && made.written) {
                    return await this.pushAgainUnderTheirs(publication, made.written);
                }
                await this.bringInOtherPushes(publication, made.anchor);
            }
        }
    }

    /**
     * Put the checkout back where `made` started, what the try wrote only: whatever another caller of
     * the shared copy has changed or staged meanwhile stays as it is. Nothing is touched when the
     * branch is no longer where the item left it, because somebody committed after it: setting it
     * back would drop their commit.
     */
    private async takeBackCommit(
        publication: ItemPublication,
        made: ItemCommit,
    ): Promise<CommitStanding> {
        try {
            if (made.anchor === null) {
                // A repository without a commit has nothing to go back to: its copy goes, and the
                // next use clones it again.
                await this.gitFacade.removeLocalDir(
                    publication.provider,
                    publication.owner,
                    publication.repo,
                );
                return 'taken back';
            }
            const head = await this.gitFacade.resolveRef(
                publication.provider,
                publication.dir,
                'HEAD',
            );
            const branch = await this.gitFacade.getCurrentBranch(
                publication.provider,
                publication.dir,
            );
            const isOnTheItemsBranch = branch !== null && branch === made.branch;
            if (!isOnTheItemsBranch) {
                this.leaveCommit(publication, 'its copy is on another branch now');
                return 'left';
            }
            const itemsHead = made.sha ?? made.anchor;
            const headIsTheItems = head === itemsHead;
            if (!headIsTheItems) {
                return await this.standingUnderAnotherHead(publication, made.sha, head);
            }
            const hasWritten = made.touched.length > 0;
            if (hasWritten) {
                await this.gitFacade.resetBranchTo(
                    publication.provider,
                    publication.dir,
                    branch,
                    made.anchor,
                    made.touched,
                );
            }
            return 'taken back';
        } catch (error) {
            this.logger.warn(
                `Could not take back the unpublished commit in ${publication.dir}: ${getErrorMessage(error)}`,
            );
            return 'left';
        }
    }

    /** Where the commit `sha` of a try stands when the copy's HEAD is another commit, `head`. */
    private async standingUnderAnotherHead(
        publication: ItemPublication,
        sha: string | null,
        head: string | null,
    ): Promise<CommitStanding> {
        if (sha === null || head === null) {
            this.leaveCommit(publication, 'somebody committed after it');
            return 'left';
        }
        const isInHistory = await this.gitFacade.isInHistoryOf(
            publication.provider,
            publication.dir,
            sha,
            head,
        );
        if (isInHistory === true) {
            return 'built on';
        }
        if (isInHistory === false) {
            return 'gone';
        }
        this.leaveCommit(publication, 'somebody committed after it');
        return 'left';
    }

    private leaveCommit(publication: ItemPublication, reason: string): void {
        this.logger.warn(`Left the unpublished commit of ${publication.dir} as it is: ${reason}.`);
    }

    /**
     * Push once more a commit somebody built on in the copy, together with theirs, after pulling in
     * what was pushed meanwhile. The item is not written again: it is in the copy's history already.
     */
    private async pushAgainUnderTheirs(
        publication: ItemPublication,
        written: WrittenItem,
    ): Promise<WrittenItem> {
        await this.gitFacade.pull(publication.dir, publication.committer, publication.gitOptions);
        await this.gitFacade.push({ dir: publication.dir }, publication.gitOptions);
        return written;
    }

    /** Bring in what was pushed after the checkout's pull, into a checkout taken back to `anchor`. */
    private async bringInOtherPushes(
        publication: ItemPublication,
        anchor: string | null,
    ): Promise<void> {
        if (anchor !== null) {
            await this.gitFacade.pull(
                publication.dir,
                publication.committer,
                publication.gitOptions,
            );
            return;
        }
        publication.dir = await this.gitFacade.cloneOrPull(
            { owner: publication.owner, repo: publication.repo, committer: publication.committer },
            publication.gitOptions,
        );
        publication.data = await DataRepository.create(publication.dir);
    }

    /**
     * Write the item to its own slug, with its markdown, then commit and push it. Only what the call
     * wrote is staged, the item's folder and the default settings of a repository without them:
     * what another writer of the shared copy has not committed yet stays out of the item's commit.
     */
    private async commitAndPushItem(
        publication: ItemPublication,
        made?: ItemCommit,
    ): Promise<WrittenItem> {
        const touched = made?.touched ?? [];
        const written = await this.writeItemFiles(publication, touched);
        await this.gitFacade.add(publication.provider, publication.dir, touched);
        const sha = await this.gitFacade.commit(
            publication.provider,
            publication.dir,
            `Add ${written.item.name}`,
            publication.committer,
        );
        if (made) {
            made.sha = sha;
            made.written = written;
        }
        await this.gitFacade.push({ dir: publication.dir }, publication.gitOptions);
        return written;
    }

    /** Write the item's files, each file or folder put in `touched` before it is written. */
    private async writeItemFiles(
        publication: ItemPublication,
        touched: string[],
    ): Promise<WrittenItem> {
        const { data } = publication;
        await this.writeSettingsFile(publication, touched);
        const item = { ...publication.item };
        const { slug, replaced } = await this.writeToOwnSlug(
            data,
            item,
            publication.replaceExisting,
        );
        item.slug = slug;
        touched.push(data.getItemFolder(slug));

        await data.createItemDir(item);
        await data.writeItem(item);

        const markdown =
            item.markdown ||
            `# ${item.name}\n\n${item.description}\n\n[${item.source_url}](${item.source_url})`;
        await data.writeItemMarkdown(item, markdown);
        return { item, replaced };
    }

    /**
     * Put the default settings file in `touched` when this try is the one that wrote it. A settings
     * file found on a later try was written by somebody else: it is neither staged nor taken back.
     */
    private async writeSettingsFile(
        publication: ItemPublication,
        touched: string[],
    ): Promise<void> {
        const { data } = publication;
        if (publication.settingsFile === 'reading') {
            publication.settingsFile = 'item when missing';
            touched.push(data.getConfigFile());
            return;
        }
        const mayWriteIt = publication.settingsFile === 'item when missing';
        if (!mayWriteIt) {
            return;
        }
        const isThere = await data.hasConfigFile();
        if (isThere) {
            return;
        }
        touched.push(data.getConfigFile());
        await data.ensureDefaultConfig();
    }

    /**
     * Submit a single item to a work's data repo.
     *
     * Credential / attribution split: the **work owner's** git
     * credentials clone+push (because the owner is the one who set up
     * the repo's auth and is guaranteed to be authorised), but the
     * **current user** is recorded as the git committer for attribution
     * (`work.resolveCommitter(user)`). This is what lets a public
     * submission from a non-owner end up in the data repo's history
     * with the submitter's name on it.
     *
     * Direct-commit vs PR mode:
     * - `submitItemDto.create_pull_request === true` always wins —
     *   forces a PR even if autoapproval or pay-to-publish would have
     *   allowed a direct commit.
     * - Otherwise, direct-commit fires when either
     *   `submitItemDto.pay_and_publish_now` is true OR the repo's
     *   `.works/works.yml` has `autoapproval: true`.
     * - In all other cases the change goes to a PR.
     */
    async submitItem(
        work: Work,
        user: User,
        submitItemDto: SubmitItemDto,
    ): Promise<SubmitItemResponseDto> {
        this.logger.debug(`Submitting item for work: ${work.slug}, item: ${submitItemDto.name}`);

        try {
            const itemData = await this.prepareItem(work, submitItemDto);
            return await inTurnOnSharedCheckout(dataCheckoutOf(work), () =>
                this.submitInSharedCheckout(work, user, submitItemDto, itemData),
            );
        } catch (error) {
            this.logger.error('Failed to submit item', error);
            return {
                status: 'error',
                slug: work.slug,
                item_name: submitItemDto.name,
                message: error instanceof Error ? error.message : 'An unexpected error occurred',
            };
        }
    }

    /**
     * Submit the item from the copy of the Work's data repository that its item calls share, as a
     * pull request or straight away. The caller holds that copy's turn: no other item call of the
     * Work writes in it meanwhile, and nobody switches it to another branch.
     */
    private async submitInSharedCheckout(
        work: Work,
        user: User,
        submitItemDto: SubmitItemDto,
        itemData: MutableItemData,
    ): Promise<SubmitItemResponseDto> {
        // Use work owner's credentials (they set up the repos)
        // but use current user as committer for attribution
        const workOwner = work.user as User;
        const committer = work.resolveCommitter(user);

        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();

        const gitOptions = {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };

        // Clone or pull the data repository
        const dest = await this.gitFacade.cloneOrPull({ owner, repo, committer }, gitOptions);
        const settings = await this.readDataConfig(dest);
        return this.submitInCheckout(work, user, submitItemDto, itemData, dest, settings);
    }

    /** The settings of the data repository checked out in `dest`, none when they cannot be read. */
    private async readDataConfig(dest: string): Promise<DataSettings> {
        const data = await DataRepository.create(dest);

        // Get config to check autoapproval settings
        const config = await data.getConfig().catch((error) => {
            this.logger.warn('Failed to get config, using defaults', error);
            return null;
        });
        return { config, writesFile: data.wroteDefaultConfig === true };
    }

    /** Submit the item from `dest`, a checkout of the Work's data repository with `settings`. */
    private async submitInCheckout(
        work: Work,
        user: User,
        submitItemDto: SubmitItemDto,
        itemData: MutableItemData,
        dest: string,
        settings: DataSettings,
    ): Promise<SubmitItemResponseDto> {
        const workOwner = work.user as User;
        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();

        const data = await DataRepository.create(dest);

        const forceCreatePR = submitItemDto.create_pull_request === true;
        const shouldDirectCommit = publishesDirectly(submitItemDto, settings.config);
        const shouldCreatePR = !shouldDirectCommit;

        this.logger.log(
            `Item submission mode: ${shouldDirectCommit ? 'direct commit to main' : 'create PR'}${forceCreatePR ? ' (forced by user)' : ''}`,
        );

        // Get main branch
        const provider = work.gitProvider;
        const defaultBranch = await this.gitFacade.getMainBranch(provider, dest);

        let branchName: string | null = null;
        if (shouldCreatePR) {
            // Create new branch for the item submission
            branchName = await this.gitFacade.switchBranch(
                provider,
                dest,
                `item-${slugifyText(submitItemDto.name)}-${Date.now()}`,
                true,
            );
            this.logger.log(`Created and switched to new branch: ${branchName}`);
        } else {
            // Switch to main branch for direct commit
            if (defaultBranch) {
                await this.gitFacade.switchBranch(provider, dest, defaultBranch).catch((err) => {
                    this.logger.error('Failed to switch to main branch', err);
                    throw new Error('Failed to switch to main branch for direct commit');
                });
            }
            this.logger.log(`Switched to main branch: ${defaultBranch}`);
        }

        // TODO: Badge processing and markdown generation should use pipeline step executors
        // For now, proceed without badges/markdown (user-submitted items don't need AI enhancement)
        const publication: ItemPublication = {
            provider,
            owner,
            repo,
            dir: dest,
            data,
            item: itemData,
            replaceExisting: submitItemDto.replace_existing === true,
            settingsFile: settingsFileWriterOf(settings),
            committer: work.resolveCommitter(user),
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        };
        let written: WrittenItem;
        if (shouldCreatePR) {
            written = await this.commitAndPushItem(publication);
        } else {
            written = await this.publishOnDefaultBranch(publication);
        }
        const { item: itemWithMarkdown, replaced } = written;

        // If direct commit, return success without PR
        if (!shouldCreatePR) {
            this.logger.log(`Item "${itemWithMarkdown.name}" committed directly to main branch`);
            return {
                status: 'success',
                slug: work.slug,
                item_name: itemWithMarkdown.name,
                item_slug: itemWithMarkdown.slug,
                replaced,
                message: `Item "${itemWithMarkdown.name}" has been successfully added and published (committed directly to ${defaultBranch}).`,
                direct_commit: true,
                item: itemWithMarkdown,
            };
        }

        // Create PR
        const prTitle = `Add ${itemWithMarkdown.name} - ${format(new Date(), 'MM/dd/yyyy HH:mm')}`;

        // Build badge information for PR body
        let badgeInfo = '';
        if (itemWithMarkdown.badges && Object.keys(itemWithMarkdown.badges).length > 0) {
            badgeInfo = '\n**Badges:**\n';
            if (itemWithMarkdown.badges.security) {
                badgeInfo += `- Security: ${itemWithMarkdown.badges.security.value} ${itemWithMarkdown.badges.security.details ? `(${itemWithMarkdown.badges.security.details})` : ''}\n`;
            }
            if (itemWithMarkdown.badges.license) {
                badgeInfo += `- License: ${itemWithMarkdown.badges.license.value} ${itemWithMarkdown.badges.license.details ? `(${itemWithMarkdown.badges.license.details})` : ''}\n`;
            }
            if (itemWithMarkdown.badges.quality) {
                badgeInfo += `- Quality: ${itemWithMarkdown.badges.quality.value} ${itemWithMarkdown.badges.quality.details ? `(${itemWithMarkdown.badges.quality.details})` : ''}\n`;
            }
        }

        const prBody =
            `Add new item: ${itemWithMarkdown.name}\n\n` +
            `**Description:** ${itemWithMarkdown.description}\n` +
            `**Source URL:** ${itemWithMarkdown.source_url}\n` +
            `**Category:** ${itemWithMarkdown.category}\n` +
            (itemWithMarkdown.brand ? `**Brand:** ${itemWithMarkdown.brand}\n` : '') +
            (itemWithMarkdown.brand_logo_url
                ? `**Brand Logo:** ${itemWithMarkdown.brand_logo_url}\n`
                : '') +
            `**Tags:** ${Array.isArray(itemWithMarkdown.tags) ? itemWithMarkdown.tags.join(', ') : ''}${badgeInfo}\n\n` +
            `Generated by [${appConfig.branding.getAppName()}](${appConfig.branding.getPlatformWebsite()})`;

        const gateFailure = await this.withheldByGate(work, dest, branchName);
        if (gateFailure) {
            return {
                status: 'error',
                slug: work.slug,
                item_name: itemWithMarkdown.name,
                item_slug: itemWithMarkdown.slug,
                message: gateFailure,
            };
        }

        const pr = await this.gitFacade.createPullRequest(
            {
                owner,
                repo,
                head: branchName!,
                base: defaultBranch!,
                title: prTitle,
                body: prBody,
            },
            {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        );

        this.logger.log(`PR #${pr.number} created for item "${itemWithMarkdown.name}"`);

        return {
            status: 'success',
            slug: work.slug,
            item_name: itemWithMarkdown.name,
            item_slug: itemWithMarkdown.slug,
            replaced,
            message: `Item "${itemWithMarkdown.name}" has been submitted for review. PR #${pr.number} created.`,
            pr_number: pr.number,
            pr_url: pr.url,
            pr_title: prTitle,
            pr_body: prBody,
            pr_branch_name: branchName!,
            auto_merged: false,
            item: itemWithMarkdown, // Return the created item for client-side list update
        };
    }

    /** The item a submission sends, with a screenshot of its source when none came with it. */
    private async prepareItem(work: Work, submitItemDto: SubmitItemDto): Promise<MutableItemData> {
        const workOwner = work.user as User;

        // Prepare item data
        // Handle both category (string) and categories (array) for backward compatibility
        const category =
            submitItemDto.categories && submitItemDto.categories.length > 0
                ? submitItemDto.categories
                : submitItemDto.category;

        const itemData: MutableItemData = {
            name: submitItemDto.name,
            description: submitItemDto.description,
            source_url: submitItemDto.source_url,
            category,
            tags: submitItemDto.tags || [],
            featured: submitItemDto.featured || false,
            order: submitItemDto.order,
            slug: submitItemDto.slug,
            brand: submitItemDto.brand,
            brand_logo_url: submitItemDto.brand_logo_url || null,
            images: submitItemDto.images || [],
            markdown: submitItemDto.markdown,
        };

        // Capture screenshot if source URL provided and no images yet. Platform demo mode
        // (R41): screenshots are off on a demo whatever provider is installed, so the
        // submission goes on exactly as with no provider. With DEMO unset this is inert.
        if (
            submitItemDto.source_url &&
            !appConfig.demo.isEnabled() &&
            this.screenshotFacade.isAvailable()
        ) {
            try {
                const result = await this.screenshotFacade.capture(
                    {
                        url: submitItemDto.source_url,
                        blockAds: true,
                        blockCookieBanners: true,
                        cache: true,
                    },
                    {
                        userId: workOwner.id,
                        workId: work.id,
                    },
                );

                if (result.success && result.cacheUrl) {
                    if (!itemData.images.includes(result.cacheUrl)) {
                        itemData.images = [result.cacheUrl, ...itemData.images];
                        this.logger.debug(`Captured screenshot for item: ${submitItemDto.name}`);
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `Failed to capture screenshot for ${submitItemDto.name}: ${error instanceof Error ? error.message : 'Unknown'}`,
                );
            }
        }

        return itemData;
    }

    async removeItem(
        work: Work,
        user: User,
        removeItemDto: RemoveItemDto,
    ): Promise<RemoveItemResponseDto> {
        return inTurnOnSharedCheckout(dataCheckoutOf(work), () =>
            this.removeInSharedCheckout(work, user, removeItemDto),
        );
    }

    /** Remove the item in the shared copy of the Work's data repository, whose turn the caller holds. */
    private async removeInSharedCheckout(
        work: Work,
        user: User,
        removeItemDto: RemoveItemDto,
    ): Promise<RemoveItemResponseDto> {
        // Security (path traversal): `item_slug` is attacker-controlled and is
        // only validated as `@IsString()` at the DTO boundary, so a value such
        // as `../../../../tmp/evil` would escape the cloned data repo when it
        // reaches `DataRepository.getItemPath` (`path.join(dataDir, slug)`,
        // which performs no confinement) — driving `fs.rm` / `fs.access` at an
        // arbitrary host path. Normalise it to a single safe slug segment up
        // front, exactly as `submitItem` already does before writing files
        // (see line ~184). `slugifyText` strips `.`, `/` and `\\`, so traversal
        // sequences cannot survive, while legitimate (already-slugified) slugs
        // are idempotent and resolve to the same directory as before.
        const itemSlug = slugifyText(removeItemDto.item_slug);
        this.logger.debug(`Removing item for work: ${work.slug}, item slug: ${itemSlug}`);

        try {
            // Use work owner's credentials (they set up the repos)
            // but use current user as committer for attribution
            const workOwner = work.user as User;
            const committer = work.resolveCommitter(user);

            const repo = work.getDataRepo();
            const owner = work.getRepoOwner();

            // Clone or pull the data repository
            const dest = await this.gitFacade.cloneOrPull(
                {
                    owner,
                    repo,
                    committer,
                },
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            const data = await DataRepository.create(dest);

            // Check if item exists
            const itemExists = await data.itemExists(itemSlug);
            if (!itemExists) {
                return {
                    status: 'error',
                    slug: work.slug,
                    item_name: 'Unknown',
                    item_slug: itemSlug,
                    message: `Item with slug '${itemSlug}' not found`,
                };
            }

            // Get item details before removal for response
            const itemData = await data.getItem(itemSlug);

            if (!itemData) {
                return {
                    status: 'error',
                    slug: work.slug,
                    item_name: 'Unknown',
                    item_slug: itemSlug,
                    message: `Failed to retrieve item details for '${itemSlug}'`,
                };
            }

            const shouldCreatePR = removeItemDto.create_pull_request === true;
            const provider = work.gitProvider;
            const defaultBranch = await this.gitFacade.getMainBranch(provider, dest);

            let branchName: string | null = null;
            if (shouldCreatePR) {
                branchName = await this.gitFacade.switchBranch(
                    provider,
                    dest,
                    `remove-${itemSlug}-${Date.now()}`,
                    true,
                );
                this.logger.log(`Created and switched to new branch: ${branchName}`);
            } else if (defaultBranch) {
                await this.gitFacade.switchBranch(provider, dest, defaultBranch).catch((err) => {
                    this.logger.error('Failed to switch to main branch', err);
                    return null;
                });
            }

            // Remove the item
            const removed = await data.removeItem(itemSlug);
            if (!removed) {
                return {
                    status: 'error',
                    slug: work.slug,
                    item_name: itemData.name,
                    item_slug: itemSlug,
                    message: `Failed to remove item '${itemSlug}'`,
                };
            }

            // Commit changes
            await this.gitFacade.addAll(provider, dest);
            const commitMessage = removeItemDto.reason
                ? `Remove ${itemData.name} - ${removeItemDto.reason}`
                : `Remove ${itemData.name}`;
            await this.gitFacade.commit(provider, dest, commitMessage, work.resolveCommitter(user));

            // Push changes
            await this.gitFacade.push(
                { dir: dest },
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            if (shouldCreatePR && branchName && defaultBranch) {
                const prTitle = `Remove ${itemData.name} - ${format(new Date(), 'MM/dd/yyyy HH:mm')}`;
                const prBody =
                    `Remove item: ${itemData.name}\n\n` +
                    `**Item Slug:** ${itemSlug}\n` +
                    `**Source URL:** ${itemData.source_url}\n` +
                    `**Category:** ${itemData.category}\n` +
                    (removeItemDto.reason ? `**Reason:** ${removeItemDto.reason}\n` : '') +
                    `\nGenerated by [${appConfig.branding.getAppName()}](${appConfig.branding.getPlatformWebsite()})`;

                const gateFailure = await this.withheldByGate(work, dest, branchName);
                if (gateFailure) {
                    return {
                        status: 'error',
                        slug: work.slug,
                        item_name: itemData.name,
                        item_slug: itemSlug,
                        message: gateFailure,
                    };
                }

                const pr = await this.gitFacade.createPullRequest(
                    {
                        owner,
                        repo,
                        head: branchName,
                        base: defaultBranch,
                        title: prTitle,
                        body: prBody,
                    },
                    {
                        userId: workOwner.id,
                        providerId: work.gitProvider,
                        workId: work.id,
                    },
                );

                return {
                    status: 'success',
                    slug: work.slug,
                    item_name: itemData.name,
                    item_slug: itemSlug,
                    message: `Item "${itemData.name}" removal has been submitted for review. PR #${pr.number} created.`,
                    pr_number: pr.number,
                    pr_url: pr.url,
                    pr_branch_name: branchName,
                    pr_title: prTitle,
                    pr_body: prBody,
                };
            }

            return {
                status: 'success',
                slug: work.slug,
                item_name: itemData.name,
                item_slug: itemSlug,
                message: `Item "${itemData.name}" removed successfully.`,
            };
        } catch (error) {
            this.logger.error('Failed to remove item', error);
            return {
                status: 'error',
                slug: work.slug,
                item_name: 'Unknown',
                item_slug: itemSlug,
                message: error instanceof Error ? error.message : 'An unexpected error occurred',
            };
        }
    }

    async updateItem(
        work: Work,
        user: User,
        updateItemDto: UpdateItemDto,
    ): Promise<SubmitItemResponseDto> {
        return inTurnOnSharedCheckout(dataCheckoutOf(work), () =>
            this.updateInSharedCheckout(work, user, updateItemDto),
        );
    }

    /** Update the item in the shared copy of the Work's data repository, whose turn the caller holds. */
    private async updateInSharedCheckout(
        work: Work,
        user: User,
        updateItemDto: UpdateItemDto,
    ): Promise<SubmitItemResponseDto> {
        // Security (path traversal): `item_slug` is attacker-controlled and is
        // only validated as `@IsString()` at the DTO boundary, so a value such
        // as `../../../../tmp/evil` would escape the cloned data repo when it
        // reaches `DataRepository.getItemPath` (`path.join(dataDir, slug)`,
        // which performs no confinement) — turning `getItem` into an arbitrary
        // `*.yml`/`*.yaml` read oracle and `writeItemMarkdown` into an
        // out-of-tree `.md` write. Normalise it to a single safe slug segment
        // up front, exactly as `submitItem` already does before writing files
        // (see line ~184). `slugifyText` strips `.`, `/` and `\\`, so traversal
        // sequences cannot survive, while legitimate (already-slugified) slugs
        // are idempotent and resolve to the same directory as before.
        const itemSlug = slugifyText(updateItemDto.item_slug);
        this.logger.debug(`Updating item metadata for work: ${work.slug}, item slug: ${itemSlug}`);

        try {
            // Use work owner's credentials (they set up the repos)
            // but use current user as committer for attribution
            const workOwner = work.user as User;
            const committer = work.resolveCommitter(user);

            const repo = work.getDataRepo();
            const owner = work.getRepoOwner();

            const dest = await this.gitFacade.cloneOrPull(
                {
                    owner,
                    repo,
                    committer,
                },
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            const data = await DataRepository.create(dest);

            const existingItem = await data.getItem(itemSlug).catch(() => null);
            if (!existingItem) {
                return {
                    status: 'error',
                    slug: work.slug,
                    item_name: 'Unknown',
                    item_slug: itemSlug,
                    message: `Item with slug '${itemSlug}' not found`,
                };
            }

            const provider = work.gitProvider;
            const defaultBranch = await this.gitFacade.getMainBranch(provider, dest);
            const shouldCreatePR = updateItemDto.create_pull_request === true;

            let branchName: string | null = null;
            if (shouldCreatePR) {
                branchName = await this.gitFacade.switchBranch(
                    provider,
                    dest,
                    `update-${itemSlug}-${Date.now()}`,
                    true,
                );
                this.logger.log(`Created and switched to new branch: ${branchName}`);
            } else if (defaultBranch) {
                await this.gitFacade.switchBranch(provider, dest, defaultBranch).catch((err) => {
                    this.logger.error('Failed to switch to main branch', err);
                    return null;
                });
            }

            const sourceUrlChanged =
                updateItemDto.source_url !== undefined &&
                updateItemDto.source_url !== existingItem.source_url;

            // Use `typeof === 'string'` (not `!== undefined`) so a client
            // sending `"markdown": null` does NOT slip into the write branch
            // — `class-validator`'s `@IsOptional()` short-circuits on null,
            // so the DTO accepts it, but `fs.writeFile(path, null)` would
            // throw downstream. Codex P1 on PR #786.
            const markdownChanged =
                typeof updateItemDto.markdown === 'string' &&
                updateItemDto.markdown !== existingItem.markdown;

            const itemUpdates: {
                featured?: boolean;
                order?: number;
                tags?: ItemData['tags'];
                source_url?: string;
                health?: { status: 'unchecked' };
                source_validation?: undefined;
                markdown?: string;
            } = {};

            if (updateItemDto.featured !== undefined) {
                itemUpdates.featured = updateItemDto.featured;
            }

            if (updateItemDto.order !== undefined && updateItemDto.order !== null) {
                itemUpdates.order = updateItemDto.order;
            }

            if (Array.isArray(updateItemDto.tags)) {
                itemUpdates.tags = tagsAfterEdit(existingItem.tags, updateItemDto.tags);
            }

            if (updateItemDto.source_url !== undefined) {
                itemUpdates.source_url = updateItemDto.source_url;
            }

            if (sourceUrlChanged) {
                itemUpdates.health = { status: 'unchecked' };
                itemUpdates.source_validation = undefined;
            }

            if (markdownChanged) {
                itemUpdates.markdown = updateItemDto.markdown;
            }

            const updatedItem = await data.updateItemMetadata(itemSlug, itemUpdates);

            if (!updatedItem) {
                return {
                    status: 'error',
                    slug: work.slug,
                    item_name: 'Unknown',
                    item_slug: itemSlug,
                    message: `Failed to update item '${itemSlug}'`,
                };
            }

            // The site renders from `data/<slug>/<slug>.md` (the YAML `markdown`
            // field is only a fallback). Keep both channels in sync when the
            // body changes so the next site generation picks up the edit.
            if (markdownChanged) {
                // `markdownChanged` is a `typeof === 'string'` check, so the
                // non-null assertion is provably safe here (null is excluded).
                await data.writeItemMarkdown(updatedItem, updateItemDto.markdown!);
            }

            await this.gitFacade.addAll(provider, dest);
            const commitMessage = markdownChanged
                ? `Update ${updatedItem.name} content`
                : sourceUrlChanged
                  ? `Update ${updatedItem.name} source`
                  : `Update ${updatedItem.name} metadata`;
            await this.gitFacade.commit(provider, dest, commitMessage, work.resolveCommitter(user));
            await this.gitFacade.push(
                { dir: dest },
                {
                    userId: workOwner.id,
                    providerId: work.gitProvider,
                    workId: work.id,
                },
            );

            if (shouldCreatePR && branchName && defaultBranch) {
                const prKind = markdownChanged
                    ? 'Update content for'
                    : sourceUrlChanged
                      ? 'Update source for'
                      : 'Update';
                const prTitle = `${prKind} ${updatedItem.name} - ${format(new Date(), 'MM/dd/yyyy HH:mm')}`;
                const prBodyKind = markdownChanged
                    ? 'Update item content'
                    : sourceUrlChanged
                      ? 'Update item source'
                      : 'Update item metadata';
                const prBody =
                    `${prBodyKind}: ${updatedItem.name}\n\n` +
                    `**Item Slug:** ${itemSlug}\n` +
                    `**Featured:** ${String(!!updatedItem.featured)}\n` +
                    `**Order:** ${updatedItem.order ?? 'n/a'}\n` +
                    `**Source URL:** ${updatedItem.source_url}\n` +
                    (markdownChanged ? `**Content:** Updated (see diff)\n` : '') +
                    `\nGenerated by [${appConfig.branding.getAppName()}](${appConfig.branding.getPlatformWebsite()})`;

                const gateFailure = await this.withheldByGate(work, dest, branchName);
                if (gateFailure) {
                    return {
                        status: 'error',
                        slug: work.slug,
                        item_name: updatedItem.name,
                        item_slug: itemSlug,
                        message: gateFailure,
                    };
                }

                const pr = await this.gitFacade.createPullRequest(
                    {
                        owner,
                        repo,
                        head: branchName,
                        base: defaultBranch,
                        title: prTitle,
                        body: prBody,
                    },
                    {
                        userId: workOwner.id,
                        providerId: work.gitProvider,
                        workId: work.id,
                    },
                );

                return {
                    status: 'success',
                    slug: work.slug,
                    item_name: updatedItem.name,
                    item_slug: itemSlug,
                    message: markdownChanged
                        ? `Item "${updatedItem.name}" content update submitted. PR #${pr.number} created.`
                        : sourceUrlChanged
                          ? `Item "${updatedItem.name}" source update submitted. PR #${pr.number} created.`
                          : `Item "${updatedItem.name}" metadata update submitted. PR #${pr.number} created.`,
                    pr_number: pr.number,
                    pr_url: pr.url,
                    pr_branch_name: branchName,
                    pr_title: prTitle,
                    pr_body: prBody,
                };
            }

            return {
                status: 'success',
                slug: work.slug,
                item_name: updatedItem.name,
                item_slug: itemSlug,
                message: markdownChanged
                    ? `Item "${updatedItem.name}" content updated.`
                    : sourceUrlChanged
                      ? `Item "${updatedItem.name}" source updated.`
                      : `Item "${updatedItem.name}" metadata updated.`,
            };
        } catch (error) {
            this.logger.error('Failed to update item metadata', error);
            return {
                status: 'error',
                slug: work.slug,
                item_name: 'Unknown',
                item_slug: itemSlug,
                message: error instanceof Error ? error.message : 'An unexpected error occurred',
            };
        }
    }
}
