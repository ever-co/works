import { isDeepStrictEqual } from 'node:util';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { GitFacadeService, type GitFacadeOptions } from '../facades/git.facade';
import { Work } from '../entities/work.entity';
import { User } from '../entities/user.entity';
import { DataRepository, IDataConfig } from '../generators/data-generator/data-repository';
import { editedFieldsAfter, editedFieldsOf } from '../generators/data-generator/edited-item-fields';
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
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../utils/shared-checkout.utils';
import { isHttpSourceUrl } from '../generators/data-generator/item-relations-fill';
import { isPublishedOnOwnSite, sitePathOf } from '../generators/site-content/site-path';
import { priceOf, priceProblem } from './item-price';
import { collectionToStore } from './item-collection';
import { type ItemDetails, detailsAfterEdit } from './item-details';
import { tagsAfterEdit } from './item-tags';

const MAX_SLUG_VARIANTS = 100;

/** What a submission can leave out. An item that is written again keeps its own value then. */
const OPTIONAL_FIELDS = [
    'tags',
    'featured',
    'order',
    'price',
    'brand',
    'brand_logo_url',
    'images',
    'markdown',
] as const;

type OptionalField = (typeof OPTIONAL_FIELDS)[number];

/** An item as it was sent: a post, page or article can come without a link. */
type SentItem = Omit<MutableItemData, 'source_url'> & { source_url?: string };
/** An item as it is read, stored or sent. */
type ReadItem = Omit<ItemData, 'source_url'> & { source_url?: string };

/** A new item and what writing, committing and pushing it from the data repository's checkout takes. */
type ItemPublication = {
    provider: string;
    owner: string;
    repo: string;
    dir: string;
    data: DataRepository;
    /** The kind of the Work, which decides what an item without a link means. */
    kind: string | null | undefined;
    item: SentItem;
    leftOut: ReadonlyArray<OptionalField>;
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

/** The item as written, under the slug it got, and the item that stood there before. */
type WrittenItem = { item: MutableItemData; replaced: ItemData | null };

/** The item was no longer in the checkout when it was to be removed or changed. */
class ItemNotInCheckoutError extends Error {}

/** The fields an update of an item writes, and what kind of change they make. */
type ItemUpdate = {
    updates: Partial<ItemDetails> & {
        featured?: boolean;
        order?: number;
        tags?: ItemData['tags'];
        price?: string;
        source_url?: string;
        health?: { status: 'unchecked' };
        source_validation?: undefined;
        markdown?: string;
        edited_fields?: string[];
    };
    sourceUrlChanged: boolean;
    markdownChanged: boolean;
    detailsChanged: boolean;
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

    const details = detailsAfterEdit(existingItem, updateItemDto);
    const detailsChanged = Object.keys(details).length > 0;
    const itemUpdates: ItemUpdate['updates'] = { ...details };

    if (updateItemDto.featured !== undefined) {
        itemUpdates.featured = updateItemDto.featured;
    }

    if (updateItemDto.order !== undefined && updateItemDto.order !== null) {
        itemUpdates.order = updateItemDto.order;
    }

    if (Array.isArray(updateItemDto.tags)) {
        itemUpdates.tags = tagsAfterEdit(existingItem.tags, updateItemDto.tags);
    }

    if (updateItemDto.price !== undefined) {
        itemUpdates.price = priceOf(updateItemDto.price);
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

    const editedFields = editedFieldsAfter(existingItem, itemUpdates);
    if (editedFields.length > 0) {
        itemUpdates.edited_fields = editedFields;
    }

    return { updates: itemUpdates, sourceUrlChanged, markdownChanged, detailsChanged };
}

/** An item as an update wrote it, and what kind of change the update made. */
type UpdatedItem = { item: ItemData } & Omit<ItemUpdate, 'updates'>;

type UpdateKind = 'content' | 'details' | 'source' | 'metadata';

const UPDATE_TITLES: Record<UpdateKind, string> = {
    content: 'Update content for',
    details: 'Update details of',
    source: 'Update source for',
    metadata: 'Update',
};

function updateKindOf(updated: UpdatedItem): UpdateKind {
    if (updated.markdownChanged) {
        return 'content';
    }
    if (updated.detailsChanged) {
        return 'details';
    }
    if (updated.sourceUrlChanged) {
        return 'source';
    }
    return 'metadata';
}

function updateCommitMessage(updated: UpdatedItem): string {
    return `Update ${updated.item.name} ${updateKindOf(updated)}`;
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

function contentOf(item: ReadItem & { updated_at?: string }): Record<string, unknown> {
    const { slug: _slug, updated_at: _updatedAt, ...content } = item;
    return JSON.parse(JSON.stringify(content));
}

function defaultLines(item: Pick<ItemData, 'name' | 'description'>): string {
    return `# ${item.name}\n\n${item.description}`;
}

/** The article of an item that was sent without one. A page of the Work's own site has no link to print. */
function defaultArticle(
    item: Pick<ItemData, 'name' | 'description' | 'source_url'>,
    kind: string | null | undefined,
): string {
    const lines = defaultLines(item);
    const hasNoLink = isPublishedOnOwnSite(kind) && !isHttpSourceUrl(item.source_url);
    if (hasNoLink) {
        return lines;
    }
    return `${lines}\n\n[${item.source_url}](${item.source_url})`;
}

/** Whether the article is only the lines made from the item's name, description and source. */
function isDefaultArticle(article: string, item: Pick<ItemData, 'name' | 'description'>): boolean {
    const text = article.trim();
    const lines = defaultLines(item);
    if (text === lines.trim()) {
        return true;
    }
    const defaultStart = `${lines}\n\n[`;
    if (!text.startsWith(defaultStart)) {
        return false;
    }
    const link = text.slice(defaultStart.length);
    return !link.includes('\n');
}

/** Whether one of the lines a default article is made of differs between the two. */
function hasOtherArticleLines(before: ItemData, after: ItemData): boolean {
    const isSameName = before.name === after.name;
    const isSameDescription = before.description === after.description;
    const isSameSource = before.source_url === after.source_url;
    return !(isSameName && isSameDescription && isSameSource);
}

function withoutDefaultArticle<T extends ReadItem>(item: T): T | Omit<T, 'markdown'> {
    if (!item.markdown || !isDefaultArticle(item.markdown, item)) {
        return item;
    }
    const { markdown: _defaultArticle, ...rest } = item;
    return rest;
}

/** The item as sent, without the path the platform gave it when nobody sent a link. */
function withoutSitePath(item: ItemData, kind: string | null | undefined): SentItem {
    const { source_url, ...rest } = item as MutableItemData;
    const isGivenPath = source_url === sitePathOf(kind, item);
    if (isGivenPath) {
        return rest;
    }
    return { source_url, ...rest };
}

/** One name from one source is one item. Without a source only the whole content can tell. */
function isSameItem(existing: SentItem, sent: SentItem): boolean {
    const existingName = String(existing.name ?? '').trim();
    if (existingName !== sent.name.trim()) {
        return false;
    }

    const existingUrl = comparableUrl(existing.source_url);
    const sentUrl = comparableUrl(sent.source_url);
    if (existingUrl || sentUrl) {
        return existingUrl === sentUrl;
    }
    return isDeepStrictEqual(
        contentOf(withoutDefaultArticle(existing)),
        contentOf(withoutDefaultArticle(sent)),
    );
}

/**
 * The item to write in the place of `existing`. What the submission left out stays, and so does
 * what a submission did not name or cannot carry (the collection, the price, the relations, the
 * badges and any key a template added). The health of a source that changed starts again, as in an
 * update.
 */
function withFieldsOf(
    existing: ItemData,
    sent: SentItem,
    leftOut: ReadonlyArray<string>,
): SentItem {
    const kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(contentOf(withoutDefaultArticle(existing)))) {
        if (!(key in sent)) {
            kept[key] = value;
            continue;
        }
        const isEmptyList = Array.isArray(value) && value.length === 0;
        if (leftOut.includes(key) && !isEmptyList) {
            kept[key] = value;
        }
    }
    const merged: SentItem = { ...sent, ...kept };
    const isNewSource = existing.source_url !== merged.source_url;
    if (isNewSource && existing.health) {
        merged.health = { status: 'unchecked' };
    }
    if (isNewSource) {
        delete merged.source_validation;
    }
    return merged;
}

/** The item under the slug it got. One without a link points at its own page of the Work's site. */
function placedAt(slug: string, item: SentItem, kind: string | null | undefined): MutableItemData {
    const link = item.source_url ?? sitePathOf(kind, { slug, name: item.name });
    return { ...item, slug, source_url: link };
}

/** The link that was sent, or no such field at all, so that an item that is replaced keeps its own. */
function linkOf(submitItemDto: SubmitItemDto): Pick<SentItem, 'source_url'> {
    if (isLinkLeftOut(submitItemDto)) {
        return {};
    }
    return { source_url: submitItemDto.source_url };
}

function isLinkLeftOut(submitItemDto: SubmitItemDto): boolean {
    return submitItemDto.source_url === undefined || submitItemDto.source_url === null;
}

const LINK_REQUIRED =
    'source_url is required for an item of this Work. Only a post of a blog, a page of a website and an article of a knowledge base can leave it out.';

/** Why the item cannot be added to this kind of Work as it was sent. */
function submissionProblem(work: Work, submitItemDto: SubmitItemDto): string | undefined {
    const isLinkMissing = isLinkLeftOut(submitItemDto) && !isPublishedOnOwnSite(work.kind);
    if (isLinkMissing) {
        return LINK_REQUIRED;
    }
    return priceProblem(work.kind, submitItemDto.price);
}

/** The line of a pull request that says where the item leads. */
function linkLine(item: ItemData): string {
    const isOwnPage = item.source_url?.startsWith('/');
    if (isOwnPage) {
        return `**Page:** ${item.source_url}\n`;
    }
    return `**Source URL:** ${item.source_url}\n`;
}

/** The line of a pull request with the price of a product; nothing for an item without one. */
function priceLine(item: ItemData): string {
    if (!item.price) {
        return '';
    }
    return `**Price:** ${item.price}\n`;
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
        item: SentItem,
        replaceExisting: boolean,
        kind: string | null | undefined,
    ): Promise<{ slug: string; replaced: ItemData | null }> {
        const askedFor = slugifyText(item.slug ?? '');
        const isUsable = replaceExisting ? askedFor !== '' : /[a-z0-9]/.test(askedFor);
        const slug = isUsable ? askedFor : slugifyOrHash(item.name, 'item');

        let candidate = slug;
        for (let variant = 2; variant <= MAX_SLUG_VARIANTS; variant += 1) {
            const placed = placedAt(candidate, item, kind);
            if (await data.writeNewItem(placed)) {
                return { slug: candidate, replaced: null };
            }
            const existing = await data.getItem(candidate).catch(() => null);
            if (replaceExisting) {
                return { slug: candidate, replaced: existing ?? placed };
            }
            const isAgain = existing !== null && isSameItem(withoutSitePath(existing, kind), item);
            if (isAgain) {
                return { slug: candidate, replaced: existing };
            }
            candidate = `${slug}-${variant}`;
        }
        throw new Error(`Too many items share the slug "${slug}"`);
    }

    /** Whether the item's `.md` file holds more than the lines made from its name and source. */
    private async hasOwnArticle(
        data: DataRepository,
        item: ItemData,
        slug: string,
    ): Promise<boolean> {
        const article = await data.getMarkdown(slug);
        if (!article?.trim()) {
            return false;
        }
        return !isDefaultArticle(article, item);
    }

    /**
     * An item without an article of its own has a file made from its name, description and source.
     * It is made again when one of them changed, or the site would go on showing the old ones.
     */
    private async renewDefaultArticle(
        data: DataRepository,
        before: ItemData,
        after: ItemData,
        slug: string,
        kind: string | null | undefined,
    ): Promise<void> {
        const text = before.markdown?.trim() ?? '';
        const hasOwnText = text !== '' && !isDefaultArticle(text, before);
        if (hasOwnText || !hasOtherArticleLines(before, after)) {
            return;
        }
        const article = await data.getMarkdown(slug).catch(() => undefined);
        if (!article?.trim()) {
            return;
        }
        await data.writeItemMarkdown({ ...after, slug }, defaultArticle(after, kind));
    }

    /**
     * The new item as a change of the checkout. Each try writes it to its own slug again, so after
     * a refused push an item that took the same slug meanwhile keeps it.
     */
    private itemChange(publication: ItemPublication): CheckoutChange<WrittenItem> {
        return {
            provider: publication.provider,
            owner: publication.owner,
            repo: publication.repo,
            dir: publication.dir,
            committer: publication.committer,
            gitOptions: publication.gitOptions,
            writeAndStage: (touched) => this.writeAndStageItem(publication, touched),
            commitMessage: itemCommitMessage,
            onNewCheckout: async (dir) => {
                publication.dir = dir;
                publication.data = await DataRepository.create(dir);
            },
        };
    }

    /**
     * Write the item and stage only what the call wrote, the item's folder and the default settings
     * of a repository without them: what another writer of the shared copy has not committed yet
     * stays out of the item's commit.
     */
    private async writeAndStageItem(
        publication: ItemPublication,
        touched: string[],
    ): Promise<WrittenItem> {
        const written = await this.writeItemFiles(publication, touched);
        await this.gitFacade.add(publication.provider, publication.dir, touched);
        return written;
    }

    /** Write the item's files, each file or folder put in `touched` before it is written. */
    private async writeItemFiles(
        publication: ItemPublication,
        touched: string[],
    ): Promise<WrittenItem> {
        const { data, item: sent } = publication;
        await this.writeSettingsFile(publication, touched);
        const { slug, replaced } = await this.writeToOwnSlug(
            data,
            sent,
            publication.replaceExisting,
            publication.kind,
        );
        const content = replaced ? withFieldsOf(replaced, sent, publication.leftOut) : sent;
        const item = placedAt(slug, content, publication.kind);
        touched.push(data.getItemFolder(slug));

        await data.createItemDir(item);
        await data.writeItem(item);

        const keepsArticle =
            replaced !== null &&
            publication.leftOut.includes('markdown') &&
            (await this.hasOwnArticle(data, replaced, slug));
        if (!keepsArticle) {
            const markdown = item.markdown || defaultArticle(item, publication.kind);
            await data.writeItemMarkdown(item, markdown);
        }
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
     * Where the Work's data repository is cloned from: the work owner's credentials, since they set
     * up the repositories, and the current user as committer, for attribution.
     */
    private dataCloneOf(work: Work, user: User) {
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
        const { clone, gitOptions } = this.dataCloneOf(work, user);
        return this.gitFacade.cloneOrPull(clone, gitOptions);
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

        const problem = submissionProblem(work, submitItemDto);
        if (problem) {
            return {
                status: 'error',
                slug: work.slug,
                item_name: submitItemDto.name,
                message: problem,
            };
        }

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
        itemData: SentItem,
    ): Promise<SubmitItemResponseDto> {
        const dest = await this.pullSharedDataCheckout(work, user);
        const collection = await this.checkedCollection(dest, submitItemDto.collection);
        if (collection) {
            itemData.collection = collection;
        }
        const settings = await this.readDataConfig(dest);
        return this.submitInCheckout(work, user, submitItemDto, itemData, dest, settings);
    }

    /**
     * The collection somebody asked for, as the items in `dest` store it. Nothing was asked for
     * when it was left out or sent as null.
     */
    private async checkedCollection(
        dest: string,
        asked: string | null | undefined,
    ): Promise<string | undefined> {
        if (typeof asked !== 'string') {
            return undefined;
        }
        const data = await DataRepository.create(dest);
        return collectionToStore(asked, await data.getCollections());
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
        itemData: SentItem,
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
            kind: work.kind,
            item: itemData,
            leftOut: OPTIONAL_FIELDS.filter((field) => submitItemDto[field] === undefined),
            replaceExisting: submitItemDto.replace_existing === true,
            settingsFile: settingsFileWriterOf(settings),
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
                replaced: replaced !== null,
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
            linkLine(itemWithMarkdown) +
            `**Category:** ${itemWithMarkdown.category}\n` +
            priceLine(itemWithMarkdown) +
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
            replaced: replaced !== null,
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
    private async prepareItem(work: Work, submitItemDto: SubmitItemDto): Promise<SentItem> {
        const workOwner = work.user as User;

        // Prepare item data
        // Handle both category (string) and categories (array) for backward compatibility
        const category =
            submitItemDto.categories && submitItemDto.categories.length > 0
                ? submitItemDto.categories
                : submitItemDto.category;

        const itemData: SentItem = {
            name: submitItemDto.name,
            description: submitItemDto.description,
            ...linkOf(submitItemDto),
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
        if (submitItemDto.price !== undefined) {
            itemData.price = priceOf(submitItemDto.price);
        }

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
            const dest = await this.pullSharedDataCheckout(work, user);
            return await this.removeInCheckout(work, user, removeItemDto, itemSlug, dest);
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
            owner,
            repo,
            dir: dest,
            committer: work.resolveCommitter(user),
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
            writeAndStage: async (touched) => {
                touched.push(data.getItemFolder(itemSlug));
                const removed = await data.removeItem(itemSlug);
                if (!removed) {
                    throw new ItemNotInCheckoutError();
                }
                await this.gitFacade.addAll(provider, dest, { paths: touched });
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
        const problem = priceProblem(work.kind, updateItemDto.price);
        if (problem) {
            return {
                status: 'error',
                slug: work.slug,
                item_name: 'Unknown',
                item_slug: updateItemDto.item_slug,
                message: problem,
            };
        }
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
            const dest = await this.pullSharedDataCheckout(work, user);
            const collection = await this.checkedCollection(dest, updateItemDto.collection);
            const update: UpdateItemDto = { ...updateItemDto, collection };
            return await this.updateInCheckout(work, user, update, itemSlug, dest);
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
            owner,
            repo,
            dir: dest,
            committer,
            gitOptions: {
                userId: workOwner.id,
                providerId: work.gitProvider,
                workId: work.id,
            },
            writeAndStage: async (touched) => {
                touched.push(data.getItemFolder(itemSlug));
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
                } else {
                    await this.renewDefaultArticle(data, current, written, itemSlug, work.kind);
                }

                await this.gitFacade.addAll(provider, dest, { paths: touched });
                return {
                    item: written,
                    sourceUrlChanged: change.sourceUrlChanged,
                    markdownChanged: change.markdownChanged,
                    detailsChanged: change.detailsChanged,
                };
            },
            commitMessage: updateCommitMessage,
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
        const markdownChanged = updated.markdownChanged;
        const updateKind = updateKindOf(updated);

        if (shouldCreatePR && branchName && defaultBranch) {
            const prTitle = `${UPDATE_TITLES[updateKind]} ${updatedItem.name} - ${format(new Date(), 'MM/dd/yyyy HH:mm')}`;
            const prBody =
                `Update item ${updateKind}: ${updatedItem.name}\n\n` +
                `**Item Slug:** ${itemSlug}\n` +
                `**Featured:** ${String(!!updatedItem.featured)}\n` +
                `**Order:** ${updatedItem.order ?? 'n/a'}\n` +
                priceLine(updatedItem) +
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
                message: `Item "${updatedItem.name}" ${updateKind} update submitted. PR #${pr.number} created.`,
                pr_number: pr.number,
                pr_url: pr.url,
                pr_branch_name: branchName,
                pr_title: prTitle,
                pr_body: prBody,
            };
        }

        const answer: SubmitItemResponseDto = {
            status: 'success',
            slug: work.slug,
            item_name: updatedItem.name,
            item_slug: itemSlug,
            message: `Item "${updatedItem.name}" ${updateKind} updated.`,
        };
        const editedFields = editedFieldsOf(updatedItem);
        if (editedFields.length > 0) {
            answer.edited_fields = editedFields;
        }
        return answer;
    }
}
