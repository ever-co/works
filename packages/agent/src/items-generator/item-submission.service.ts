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
import {
    type CheckoutChange,
    commitAndPushChange,
    commitAndPushOnce,
} from '../utils/git-push.utils';
import { withOwnCheckouts } from '../utils/own-checkout.utils';

const MAX_SLUG_VARIANTS = 100;

/** A new item and what writing, committing and pushing it from the data repository's checkout takes. */
type ItemPublication = {
    provider: string;
    dir: string;
    data: DataRepository;
    item: MutableItemData;
    replaceExisting: boolean;
    committer: GitCommitter;
    gitOptions: GitFacadeOptions;
};

/** The item as written, under the slug it got. */
type WrittenItem = { item: MutableItemData; replaced: boolean };

/** The item was no longer in the checkout when it was to be removed or changed. */
class ItemNotInCheckoutError extends Error {}

/** The fields an update of an item writes, and what kind of change they make. */
type ItemUpdate = {
    updates: {
        featured?: boolean;
        order?: number;
        source_url?: string;
        health?: { status: 'unchecked' };
        source_validation?: undefined;
        markdown?: string;
    };
    sourceUrlChanged: boolean;
    markdownChanged: boolean;
};

/** What updating `existingItem` with `updateItemDto` changes in it. */
function itemUpdateFor(existingItem: ItemData, updateItemDto: UpdateItemDto): ItemUpdate {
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

    const itemUpdates: ItemUpdate['updates'] = {};

    if (updateItemDto.featured !== undefined) {
        itemUpdates.featured = updateItemDto.featured;
    }

    if (updateItemDto.order !== undefined && updateItemDto.order !== null) {
        itemUpdates.order = updateItemDto.order;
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

    return { updates: itemUpdates, sourceUrlChanged, markdownChanged };
}

/** An item as an update wrote it, and what kind of change the update made. */
type UpdatedItem = { item: ItemData } & Omit<ItemUpdate, 'updates'>;

function updateCommitMessage(
    name: string,
    markdownChanged: boolean,
    sourceUrlChanged: boolean,
): string {
    if (markdownChanged) {
        return `Update ${name} content`;
    }
    if (sourceUrlChanged) {
        return `Update ${name} source`;
    }
    return `Update ${name} metadata`;
}

function itemCommitMessage(written: WrittenItem): string {
    return `Add ${written.item.name}`;
}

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
     * The new item as a change of the checkout. Each try writes it to its own slug again, so after
     * a refused push an item that took the same slug meanwhile keeps it.
     */
    private itemChange(publication: ItemPublication): CheckoutChange<WrittenItem> {
        return {
            provider: publication.provider,
            dir: publication.dir,
            committer: publication.committer,
            gitOptions: publication.gitOptions,
            writeAndStage: () => this.writeAndStageItem(publication),
            commitMessage: itemCommitMessage,
        };
    }

    private async writeAndStageItem(publication: ItemPublication): Promise<WrittenItem> {
        const written = await this.writeItemFiles(publication);
        await this.gitFacade.add(publication.provider, publication.dir, '.');
        return written;
    }

    private async writeItemFiles(publication: ItemPublication): Promise<WrittenItem> {
        const { data } = publication;
        const item = { ...publication.item };
        const { slug, replaced } = await this.writeToOwnSlug(
            data,
            item,
            publication.replaceExisting,
        );
        item.slug = slug;

        await data.createItemDir(item);
        await data.writeItem(item);

        const markdown =
            item.markdown ||
            `# ${item.name}\n\n${item.description}\n\n[${item.source_url}](${item.source_url})`;
        await data.writeItemMarkdown(item, markdown);
        return { item, replaced };
    }

    /**
     * Where the Work's data repository is cloned from: the work owner's credentials, since they set
     * up the repositories, and the current user as committer, for attribution.
     */
    private dataCheckoutOf(work: Work, user: User) {
        const workOwner = work.user as User;
        const clone = {
            owner: work.getRepoOwner(),
            repo: work.getDataRepo(),
            committer: work.resolveCommitter(user),
        };
        const gitOptions = {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };
        return { clone, gitOptions };
    }

    /** The copy of the Work's data repository that its submissions share, pulled. */
    private pullSharedDataCheckout(work: Work, user: User): Promise<string> {
        const { clone, gitOptions } = this.dataCheckoutOf(work, user);
        return this.gitFacade.cloneOrPull(clone, gitOptions);
    }

    /**
     * Run `use` on a copy of the Work's data repository that only this call uses, removed
     * afterwards. A refused commit is taken back with a forced checkout, which in a copy shared by
     * the Work's submissions would also remove what another one has written and not committed yet.
     */
    private inOwnDataCheckout<T>(
        work: Work,
        user: User,
        use: (dest: string) => Promise<T>,
    ): Promise<T> {
        const { clone, gitOptions } = this.dataCheckoutOf(work, user);
        return withOwnCheckouts(
            this.gitFacade,
            `work:${work.id}:item-submission`,
            [clone],
            gitOptions,
            ([dest]) => use(dest),
        );
    }

    /**
     * Run `use` on the shared copy of the Work's data repository for a change sent as a pull
     * request, as the README step after it switches that copy to the change's branch, and on a copy
     * of its own for a change published straight away, the only way that takes a commit back.
     */
    private async inDataCheckoutFor<T>(
        work: Work,
        user: User,
        sentAsPullRequest: boolean,
        use: (dest: string) => Promise<T>,
    ): Promise<T> {
        if (sentAsPullRequest) {
            const dest = await this.pullSharedDataCheckout(work, user);
            return use(dest);
        }
        return this.inOwnDataCheckout(work, user, use);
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
            const dest = await this.pullSharedDataCheckout(work, user);
            const config = await this.readDataConfig(dest);

            // A pull request is made from the shared copy, as before: the README step that follows
            // switches that copy to the item's branch.
            if (!publishesDirectly(submitItemDto, config)) {
                return await this.submitInCheckout(work, user, submitItemDto, dest, config);
            }

            // An item published straight away is written in a copy of its own: a refused push is
            // taken back with a forced checkout, which in the shared copy would also remove what
            // another submission has written and not committed yet.
            return await this.inOwnDataCheckout(work, user, (own) =>
                this.submitInCheckout(work, user, submitItemDto, own, config),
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

    /** The settings of the data repository checked out in `dest`, or none when they cannot be read. */
    private async readDataConfig(dest: string): Promise<IDataConfig | null> {
        const data = await DataRepository.create(dest);

        // Get config to check autoapproval settings
        return data.getConfig().catch((error) => {
            this.logger.warn('Failed to get config, using defaults', error);
            return null;
        });
    }

    /** Submit the item from `dest`, a checkout of the Work's data repository with settings `config`. */
    private async submitInCheckout(
        work: Work,
        user: User,
        submitItemDto: SubmitItemDto,
        dest: string,
        config: IDataConfig | null,
    ): Promise<SubmitItemResponseDto> {
        const workOwner = work.user as User;
        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();

        const data = await DataRepository.create(dest);

        const forceCreatePR = submitItemDto.create_pull_request === true;
        const shouldDirectCommit = publishesDirectly(submitItemDto, config);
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

        // TODO: Badge processing and markdown generation should use pipeline step executors
        // For now, proceed without badges/markdown (user-submitted items don't need AI enhancement)
        const publication: ItemPublication = {
            provider,
            dir: dest,
            data,
            item: itemData,
            replaceExisting: submitItemDto.replace_existing === true,
            committer: work.resolveCommitter(user),
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
        };
        const change = this.itemChange(publication);
        let written: WrittenItem;
        if (shouldCreatePR) {
            written = await commitAndPushOnce(this.gitFacade, change);
        } else {
            written = await commitAndPushChange(this.gitFacade, change);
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

    async removeItem(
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
            const sentAsPullRequest = removeItemDto.create_pull_request === true;
            return await this.inDataCheckoutFor(work, user, sentAsPullRequest, (dest) =>
                this.removeInCheckout(work, user, removeItemDto, itemSlug, dest),
            );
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

    /** Remove the item from `dest`, a checkout of the Work's data repository. */
    private async removeInCheckout(
        work: Work,
        user: User,
        removeItemDto: RemoveItemDto,
        itemSlug: string,
        dest: string,
    ): Promise<RemoveItemResponseDto> {
        const workOwner = work.user as User;
        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();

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

        const commitMessage = removeItemDto.reason
            ? `Remove ${itemData.name} - ${removeItemDto.reason}`
            : `Remove ${itemData.name}`;
        const removal: CheckoutChange<void> = {
            provider,
            dir: dest,
            committer: work.resolveCommitter(user),
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
            writeAndStage: async () => {
                const removed = await data.removeItem(itemSlug);
                if (!removed) {
                    throw new ItemNotInCheckoutError();
                }
                await this.gitFacade.addAll(provider, dest);
            },
            commitMessage: () => commitMessage,
        };

        try {
            if (shouldCreatePR) {
                await commitAndPushOnce(this.gitFacade, removal);
            } else {
                await commitAndPushChange(this.gitFacade, removal);
            }
        } catch (error) {
            if (!(error instanceof ItemNotInCheckoutError)) {
                throw error;
            }
            return {
                status: 'error',
                slug: work.slug,
                item_name: itemData.name,
                item_slug: itemSlug,
                message: `Failed to remove item '${itemSlug}'`,
            };
        }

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
    }

    async updateItem(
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
            const sentAsPullRequest = updateItemDto.create_pull_request === true;
            return await this.inDataCheckoutFor(work, user, sentAsPullRequest, (dest) =>
                this.updateInCheckout(work, user, updateItemDto, itemSlug, dest),
            );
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

    /** Update the item in `dest`, a checkout of the Work's data repository. */
    private async updateInCheckout(
        work: Work,
        user: User,
        updateItemDto: UpdateItemDto,
        itemSlug: string,
        dest: string,
    ): Promise<SubmitItemResponseDto> {
        const workOwner = work.user as User;
        const committer = work.resolveCommitter(user);
        const repo = work.getDataRepo();
        const owner = work.getRepoOwner();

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

        // Each try works the update out against the item as the checkout holds it, so after a
        // refused push the result is the same as if this request had come after the change pushed
        // meanwhile: what that change set stays, and the source is checked again only when this
        // update gives it another address.
        const update: CheckoutChange<UpdatedItem> = {
            provider,
            dir: dest,
            committer,
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
            writeAndStage: async () => {
                const current = await data.getItem(itemSlug).catch(() => null);
                if (!current) {
                    throw new ItemNotInCheckoutError();
                }
                const change = itemUpdateFor(current, updateItemDto);
                const written = await data.updateItemMetadata(itemSlug, change.updates);
                if (!written) {
                    throw new ItemNotInCheckoutError();
                }

                // The site renders from `data/<slug>/<slug>.md` (the YAML `markdown`
                // field is only a fallback). Keep both channels in sync when the
                // body changes so the next site generation picks up the edit.
                if (change.markdownChanged) {
                    // `markdownChanged` is a `typeof === 'string'` check, so the
                    // non-null assertion is provably safe here (null is excluded).
                    await data.writeItemMarkdown(written, updateItemDto.markdown!);
                }

                await this.gitFacade.addAll(provider, dest);
                return {
                    item: written,
                    sourceUrlChanged: change.sourceUrlChanged,
                    markdownChanged: change.markdownChanged,
                };
            },
            commitMessage: (updated) =>
                updateCommitMessage(
                    updated.item.name,
                    updated.markdownChanged,
                    updated.sourceUrlChanged,
                ),
        };

        let updated: UpdatedItem;
        try {
            if (shouldCreatePR) {
                updated = await commitAndPushOnce(this.gitFacade, update);
            } else {
                updated = await commitAndPushChange(this.gitFacade, update);
            }
        } catch (error) {
            if (!(error instanceof ItemNotInCheckoutError)) {
                throw error;
            }
            return {
                status: 'error',
                slug: work.slug,
                item_name: 'Unknown',
                item_slug: itemSlug,
                message: `Failed to update item '${itemSlug}'`,
            };
        }
        const updatedItem = updated.item;
        const sourceUrlChanged = updated.sourceUrlChanged;
        const markdownChanged = updated.markdownChanged;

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
    }
}
