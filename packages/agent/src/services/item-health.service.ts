import {
    Inject,
    Injectable,
    InternalServerErrorException,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import { differenceInMinutes, format, parse } from 'date-fns';
import { z } from 'zod';
import type {
    ItemData,
    ItemHealth,
    ItemHealthStatus,
    ItemSourceValidation,
} from '@ever-works/contracts';
import type { GitCommitter } from '@ever-works/plugin';
import { Work } from '@src/entities/work.entity';
import { User } from '@src/entities/user.entity';
import { WorkOwnershipService } from './work-ownership.service';
import { GitFacadeService } from '../facades/git.facade';
import { AiFacadeService } from '../facades/ai.facade';
import { ContentExtractorFacadeService } from '../facades/content-extractor.facade';
import { DataRepository } from '../generators/data-generator/data-repository';
import { sitePathOf } from '../generators/site-content/site-path';
import { commitAndPushChange } from '../utils/git-push.utils';
import { dataCheckoutOf, inTurnOnSharedCheckout } from '../utils/shared-checkout.utils';
import type { CheckItemHealthResponseDto } from '../items-generator/dto';
import { CACHE_MANAGER, type Cache } from '../cache';
import { assertNotRepositoryWork } from '../works/repository-work-guard';
import { assertNotAppWork } from '../works/app-work-guard';

type HealthCheckTrigger = 'manual' | 'schedule';

type CheckLinkResult = {
    status: 'alive' | 'dead' | 'invalid';
    statusCode?: number;
};

type CheckLinksFn = (
    urls: string[],
    options?: {
        concurrency?: number;
        timeout?: { request?: number };
        retry?: { limit?: number };
    },
) => Promise<Record<string, CheckLinkResult>>;

/** What the check of one item found, to be written onto it. */
type ItemCheck = {
    item: ItemData;
    health: ItemData['health'];
    source_validation: ItemData['source_validation'];
};

type WorkHealthCheckResult = {
    checkedCount: number;
    changedCount: number;
    items: ItemData[];
    missingReason?: 'not_found' | 'missing_source_url';
};

const sourceValidationSchema = z.object({
    accuracy_status: z.enum(['accurate', 'generic', 'weak', 'unknown']),
    confidence_score: z.number().min(0).max(1).nullable(),
    is_relevant: z.boolean(),
    is_specific: z.boolean(),
    is_official: z.boolean(),
    reason: z.string(),
    suggested_source_url: z.string().url().nullable().optional(),
});

const SOURCE_VALIDATION_PROMPT = `You are validating whether a URL is a good source for a work item.

Return a judgment about the source quality, not just whether the URL opens.

Item Name: {itemName}
Item Description: {itemDescription}
Candidate URL: {candidateUrl}
HTTP Check Summary: {httpSummary}
Extracted Page Content (first 2000 chars): {pageContent}

Decide whether this URL is:
- accurate: clearly the right, relevant, and specific source for the item
- generic: reachable and relevant, but too generic (homepage/root domain/company home)
- weak: somewhat related, but weak, indirect, or not a good canonical source
- unknown: not enough evidence to judge confidently

Rules:
- Prefer official product pages, official documentation, official repositories, or canonical package pages.
- A generic company homepage is usually generic if it does not clearly focus on the item itself.
- Blog posts, news articles, and third-party reviews are usually weak unless they are the only credible source.
- If the item is a product/feature but the URL is only a root domain or broad company homepage, prefer generic instead of accurate.
- If the HTTP check already indicates the link is clearly broken, do not return accurate.
- Be conservative. If unsure, return unknown.
`;

const MANUAL_ACCURACY_CACHE_MINUTES = 60;
const SCHEDULE_RECHECK_CACHE_MINUTES = 24 * 60;
const MANUAL_RESPONSE_CACHE_MINUTES = 5;

/**
 * No check could be written onto its item any more, since each was moved or removed meanwhile:
 * nothing is saved, and the items are answered as the checks found them.
 */
class NothingToSaveError extends Error {
    constructor(readonly checkedItems: ItemData[]) {
        super('No item check is left to save');
    }
}

@Injectable()
export class ItemHealthService {
    private readonly logger = new Logger(ItemHealthService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly aiFacade: AiFacadeService,
        private readonly contentExtractorFacade: ContentExtractorFacadeService,
        @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
        @Optional()
        private readonly ownershipService?: WorkOwnershipService,
    ) {}

    async checkItem(
        workId: string,
        itemSlug: string,
        user: User,
    ): Promise<CheckItemHealthResponseDto> {
        if (!this.ownershipService) {
            throw new InternalServerErrorException(
                'Item source validation service is not configured for manual checks',
            );
        }

        const { work } = await this.ownershipService.ensureCanEdit(workId, user.id);
        // The check clones the data repository and commits health metadata
        // back into it — neither has a place in a wrapped code repository.
        assertNotRepositoryWork(work, 'item source validation');
        // APW-01 T10 (lane aw-safety) — an App Work has no items to validate.
        assertNotAppWork(work, 'item source validation');
        const cacheKey = this.buildManualCheckCacheKey(workId, itemSlug);
        const cachedResult = await this.cacheManager?.get<CheckItemHealthResponseDto>(cacheKey);
        if (cachedResult) {
            return cachedResult;
        }

        const result = await this.checkWorkItems(work, user, {
            trigger: 'manual',
            itemSlugs: [itemSlug],
        });

        const item = result.items[0];
        if (!item) {
            if (result.missingReason === 'missing_source_url') {
                throw new NotFoundException(`Item '${itemSlug}' has no source URL to check`);
            }

            throw new NotFoundException(`Item '${itemSlug}' not found`);
        }

        const response: CheckItemHealthResponseDto = {
            status: 'success',
            item_slug: item.slug || itemSlug,
            item_name: item.name,
            message: this.buildManualMessage(item.health, item.source_validation),
            item,
            health: item.health,
        };

        await this.cacheManager?.set(cacheKey, response, MANUAL_RESPONSE_CACHE_MINUTES * 60 * 1000);

        return response;
    }

    async runScheduledCheck(work: Work, user: User): Promise<WorkHealthCheckResult> {
        try {
            return await this.checkWorkItems(work, user, { trigger: 'schedule' });
        } catch (error) {
            this.logger.warn(
                `Failed scheduled item health check for work ${work.slug}: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw error;
        }
    }

    private async checkWorkItems(
        work: Work,
        user: User,
        options: { trigger: HealthCheckTrigger; itemSlugs?: string[] },
    ): Promise<WorkHealthCheckResult> {
        const committer = work.resolveCommitter(user);

        // The items are read in the Work's turn on the shared copy of its data repository, and the
        // results written in another turn: the links and sources are checked in between, which can
        // take minutes, without holding up the Work's item calls.
        const allItems = await inTurnOnSharedCheckout(dataCheckoutOf(work), async () => {
            const dest = await this.pullDataCheckout(work, committer);
            const data = await DataRepository.create(dest);
            return data.getItems();
        });

        const itemsToCheck = allItems
            .filter((item): item is ItemData => Boolean(item))
            .filter((item) => {
                if (!item.slug || !item.source_url) {
                    return false;
                }

                // A post, page or article without a link of its own points at its page on the
                // Work's site: there is no outside source to check.
                const isOwnPage = item.source_url === sitePathOf(work.kind, item);
                if (isOwnPage) {
                    return false;
                }

                if (!options.itemSlugs?.length) {
                    return true;
                }

                return options.itemSlugs.includes(item.slug);
            })
            .filter((item) => !this.shouldSkipCheck(item, options.trigger));

        if (options.itemSlugs?.length && itemsToCheck.length === 0) {
            const requestedSlug = options.itemSlugs[0];
            const matchingItem = allItems.find((item) => item?.slug === requestedSlug);

            return {
                checkedCount: 0,
                changedCount: 0,
                items: [],
                missingReason: matchingItem ? 'missing_source_url' : 'not_found',
            };
        }

        if (itemsToCheck.length === 0) {
            return {
                checkedCount: 0,
                changedCount: 0,
                items: [],
            };
        }

        const checkLinks = await this.loadChecker();
        const uniqueUrls = [
            ...new Set(
                itemsToCheck
                    .map((item) => item.source_url)
                    .filter((url): url is string => typeof url === 'string' && url.length > 0),
            ),
        ];
        const results = await checkLinks(uniqueUrls, {
            concurrency: 4,
            timeout: { request: 30000 },
            retry: { limit: 2 },
        });

        let changedCount = 0;
        const checks: ItemCheck[] = [];

        for (const item of itemsToCheck) {
            const result = results[item.source_url];
            const nextHealth = this.buildItemHealth(item.health, result, options.trigger);
            const nextSourceValidation = await this.buildSourceValidation(
                item,
                nextHealth,
                options.trigger,
                work,
                user,
            );

            checks.push({
                item,
                health: nextHealth,
                source_validation: nextSourceValidation,
            });

            if (!this.areHealthStatesEqual(item.health, nextHealth)) {
                changedCount += 1;
            }
        }

        const checkedItems = await inTurnOnSharedCheckout(dataCheckoutOf(work), () =>
            this.saveItemChecks(work, committer, options.trigger, checks),
        );

        return {
            checkedCount: checkedItems.length,
            changedCount,
            items: checkedItems,
        };
    }

    /** Pull the shared copy of the Work's data repository, with its owner's credentials. */
    private pullDataCheckout(work: Work, committer: GitCommitter): Promise<string> {
        return this.gitFacade.cloneOrPull(
            { owner: work.getRepoOwner(), repo: work.getDataRepo(), committer },
            this.gitOptionsOf(work),
        );
    }

    private gitOptionsOf(work: Work) {
        const workOwner = work.user as User;
        return {
            userId: workOwner.id,
            providerId: work.gitProvider,
            workId: work.id,
        };
    }

    /**
     * Write the checks onto the items of the shared copy, commit and push them. A push refused
     * because somebody pushed first is taken back for the checked items only, pulled, and the checks
     * are written again onto the items as the pull left them before the second push.
     */
    private async saveItemChecks(
        work: Work,
        committer: GitCommitter,
        trigger: HealthCheckTrigger,
        checks: ItemCheck[],
    ): Promise<ItemData[]> {
        const dest = await this.pullDataCheckout(work, committer);
        try {
            return await commitAndPushChange(this.gitFacade, {
                provider: work.gitProvider,
                owner: work.getRepoOwner(),
                repo: work.getDataRepo(),
                dir: dest,
                committer,
                gitOptions: this.gitOptionsOf(work),
                writeAndStage: (touched) =>
                    this.writeItemChecks(work.gitProvider, dest, checks, touched),
                commitMessage: (written) => this.buildCommitMessage(trigger, written.length),
            });
        } catch (error) {
            if (error instanceof NothingToSaveError) {
                return error.checkedItems;
            }
            throw error;
        }
    }

    /** Write each check onto its item as the checkout holds it, and stage those items only. */
    private async writeItemChecks(
        provider: string,
        dest: string,
        checks: ItemCheck[],
        touched: string[],
    ): Promise<ItemData[]> {
        const data = await DataRepository.create(dest);
        const checkedItems: ItemData[] = [];
        for (const check of checks) {
            checkedItems.push(await this.writeItemCheck(data, check, touched));
        }
        const wroteNothing = touched.length === 0;
        if (wroteNothing) {
            throw new NothingToSaveError(checkedItems);
        }
        await this.gitFacade.addAll(provider, data.dir, { paths: touched });
        return checkedItems;
    }

    /**
     * Write one check onto its item, unless somebody gave the item another source meanwhile: the
     * result was for the old address, so the item is answered as the checkout holds it. An item
     * removed meanwhile is answered with its result and nothing is written for it.
     */
    private async writeItemCheck(
        data: DataRepository,
        check: ItemCheck,
        touched: string[],
    ): Promise<ItemData> {
        const slug = check.item.slug!;
        const checked: ItemData = {
            ...check.item,
            health: check.health,
            source_validation: check.source_validation,
        };
        const current = await data.getItem(slug).catch(() => null);
        if (current === null) {
            return checked;
        }
        const sourceMoved = current.source_url !== check.item.source_url;
        if (sourceMoved) {
            return current;
        }

        touched.push(data.getItemFolder(slug));
        const updatedItem = await data.updateItem(slug, {
            health: check.health,
            source_validation: check.source_validation,
        });
        return updatedItem ?? checked;
    }

    private buildItemHealth(
        previous: ItemHealth | undefined,
        result: CheckLinkResult | undefined,
        trigger: HealthCheckTrigger,
    ): ItemHealth {
        const checkedAt = format(new Date(), 'yyyy-MM-dd HH:mm');
        const previousFailures = previous?.failure_count || 0;

        if (!result) {
            return {
                status: 'unknown',
                checked_at: checkedAt,
                status_code: null,
                message: 'Automated check could not verify the source URL',
                failure_count: previousFailures + 1,
                checked_via: trigger,
            };
        }

        const status = this.mapHealthStatus(result);
        const failureCount = status === 'healthy' ? 0 : previousFailures + 1;

        return {
            status,
            checked_at: checkedAt,
            status_code: result.statusCode ?? null,
            message: this.buildHealthMessage(result, status),
            failure_count: failureCount,
            checked_via: trigger,
        };
    }

    private mapHealthStatus(result: CheckLinkResult): ItemHealthStatus {
        if (result.status === 'alive') {
            return 'healthy';
        }

        if (result.status === 'invalid') {
            return 'broken';
        }

        const statusCode = result.statusCode;
        if (statusCode === 404 || statusCode === 410) {
            return 'broken';
        }

        if (statusCode === 401 || statusCode === 403 || statusCode === 429) {
            return 'unknown';
        }

        if (statusCode && statusCode >= 500) {
            return 'unknown';
        }

        return 'unknown';
    }

    private buildHealthMessage(result: CheckLinkResult, status: ItemHealthStatus): string | null {
        if (status === 'healthy') {
            return null;
        }

        if (result.status === 'invalid') {
            return 'Invalid or unsupported source URL';
        }

        if (result.statusCode) {
            return `Source URL returned HTTP ${result.statusCode}`;
        }

        return 'Automated check could not verify the source URL';
    }

    private async buildSourceValidation(
        item: ItemData,
        health: ItemHealth,
        trigger: HealthCheckTrigger,
        work: Work,
        user: User,
    ): Promise<ItemSourceValidation> {
        const checkedAt = health.checked_at || format(new Date(), 'yyyy-MM-dd HH:mm');
        const baseReachabilityStatus = this.mapReachabilityStatus(health);

        if (baseReachabilityStatus === 'broken') {
            return {
                reachability_status: 'broken',
                accuracy_status: 'unknown',
                checked_at: checkedAt,
                confidence_score: 1,
                is_relevant: false,
                is_specific: false,
                is_official: false,
                reason: health.message || 'Source URL is broken',
                suggested_source_url: null,
            };
        }

        if (!this.aiFacade.isConfigured()) {
            return {
                reachability_status: baseReachabilityStatus,
                accuracy_status: 'unknown',
                checked_at: checkedAt,
                confidence_score: null,
                is_relevant: false,
                is_specific: false,
                is_official: false,
                reason: 'AI source validation is not configured',
                suggested_source_url: null,
            };
        }

        const cachedValidation = this.getReusableAccuracyValidation(item, trigger);
        if (cachedValidation) {
            return {
                ...cachedValidation,
                reachability_status:
                    baseReachabilityStatus === 'unknown'
                        ? cachedValidation.reachability_status
                        : baseReachabilityStatus,
                checked_at: checkedAt,
            };
        }

        const extracted = await this.contentExtractorFacade.extractContent(
            item.source_url,
            undefined,
            {
                userId: user.id,
                workId: work.id,
            },
        );

        const pageContent = extracted?.rawContent?.slice(0, 2000) || '';
        const reachabilityStatus = this.resolveReachabilityStatus(
            baseReachabilityStatus,
            pageContent,
        );
        // Security: sanitize the HTTP summary (derived from health.message/status) before
        // it enters the LLM prompt, matching the treatment of the other prompt variables.
        const httpSummary = this.sanitizePromptVariable(this.buildHttpSummary(health), 300);

        try {
            const { result } = await this.aiFacade.askJson(
                SOURCE_VALIDATION_PROMPT,
                sourceValidationSchema,
                {
                    variables: {
                        itemName: this.sanitizePromptVariable(item.name, 200),
                        itemDescription: this.sanitizePromptVariable(item.description || '', 500),
                        // Security: source_url comes from externally controlled repo YAML; sanitize
                        // it (strip newlines/injection tokens) like the sibling prompt variables to
                        // prevent prompt injection via crafted source URLs.
                        candidateUrl: this.sanitizePromptVariable(item.source_url, 500),
                        httpSummary,
                        pageContent: this.sanitizePromptVariable(pageContent, 2000),
                    },
                    routing: {
                        complexity: 'simple',
                        autoEscalate: true,
                    },
                    temperature: 0,
                },
                {
                    userId: user.id,
                    workId: work.id,
                },
            );

            return {
                reachability_status: reachabilityStatus,
                accuracy_status: result.accuracy_status,
                checked_at: checkedAt,
                confidence_score: result.confidence_score,
                is_relevant: result.is_relevant,
                is_specific: result.is_specific,
                is_official: result.is_official,
                reason: result.reason,
                suggested_source_url: result.suggested_source_url ?? null,
            };
        } catch (error) {
            this.logger.warn(
                `AI source validation failed for ${item.source_url}: ${error instanceof Error ? error.message : String(error)}`,
            );

            return {
                reachability_status: reachabilityStatus,
                accuracy_status: 'unknown',
                checked_at: checkedAt,
                confidence_score: null,
                is_relevant: false,
                is_specific: false,
                is_official: false,
                reason: 'AI could not validate this source',
                suggested_source_url: null,
            };
        }
    }

    private mapReachabilityStatus(health: ItemHealth): ItemSourceValidation['reachability_status'] {
        if (health.status === 'healthy') {
            return 'reachable';
        }

        if (health.status === 'broken') {
            return 'broken';
        }

        return 'unknown';
    }

    private shouldSkipCheck(item: ItemData, trigger: HealthCheckTrigger): boolean {
        if (trigger !== 'schedule') {
            return false;
        }

        return this.wasCheckedRecently(
            item.source_validation?.checked_at || item.health?.checked_at,
            SCHEDULE_RECHECK_CACHE_MINUTES,
        );
    }

    private getReusableAccuracyValidation(
        item: ItemData,
        trigger: HealthCheckTrigger,
    ): ItemSourceValidation | null {
        if (trigger !== 'manual') {
            return null;
        }

        const validation = item.source_validation;
        if (!validation) {
            return null;
        }

        if (!this.wasCheckedRecently(validation.checked_at, MANUAL_ACCURACY_CACHE_MINUTES)) {
            return null;
        }

        return validation;
    }

    /**
     * Has the item been checked within the freshness window?
     *
     * **Format coupling**: parses `checkedAt` as `'yyyy-MM-dd HH:mm'`
     * (date-fns `parse`, NOT ISO 8601). This matches the format
     * `buildItemHealth` and `buildSourceValidation` write via
     * `format(new Date(), 'yyyy-MM-dd HH:mm')`. The string has NO
     * timezone — both writer and reader assume the server's local
     * time. If the platform ever runs in a multi-region or
     * timezone-shifting fleet, this couples to "all writers and
     * readers use the same TZ"; deploy to UTC everywhere and the
     * coupling holds.
     *
     * Returns `false` (i.e. "treat as not recently checked, run a
     * fresh check") for both an empty string and a malformed value
     * — fail-safe; the cost is at most one redundant check.
     */
    private wasCheckedRecently(
        checkedAt: string | undefined,
        freshnessWindowMinutes: number,
    ): boolean {
        if (!checkedAt) {
            return false;
        }

        const parsedCheckedAt = parse(checkedAt, 'yyyy-MM-dd HH:mm', new Date());
        if (Number.isNaN(parsedCheckedAt.getTime())) {
            return false;
        }

        return differenceInMinutes(new Date(), parsedCheckedAt) < freshnessWindowMinutes;
    }

    private buildHttpSummary(health: ItemHealth): string {
        const parts: string[] = [`status=${health.status}`];

        if (health.status_code) {
            parts.push(`status_code=${health.status_code}`);
        }

        if (health.message) {
            parts.push(`message=${health.message}`);
        }

        return parts.join(', ');
    }

    private buildCommitMessage(trigger: HealthCheckTrigger, itemCount: number): string {
        if (trigger === 'schedule') {
            return `chore: refresh item health for ${itemCount} item${itemCount === 1 ? '' : 's'}`;
        }

        return `chore: re-check item health for ${itemCount} item${itemCount === 1 ? '' : 's'}`;
    }

    private buildManualMessage(
        health: ItemHealth | undefined,
        validation: ItemSourceValidation | undefined,
    ): string {
        const parts: string[] = ['Item source check completed.'];

        if (validation) {
            parts.push(this.buildReachabilitySummary(validation));
            parts.push(this.buildAccuracySummary(validation));
        } else if (health?.status === 'broken') {
            parts.push('Reachability: broken link.');
        } else if (health?.status === 'healthy') {
            parts.push('Reachability: reachable.');
        } else if (health?.status === 'unknown' || health?.status === 'warning') {
            parts.push('Reachability: could not verify.');
        }

        if (validation?.reason && validation.accuracy_status !== 'accurate') {
            parts.push(validation.reason);
        }

        if (
            !validation &&
            health?.message &&
            health.status !== 'healthy' &&
            health.message !== 'Automated check could not verify the source URL'
        ) {
            parts.push(health.message);
        }

        return parts.join(' ');
    }

    private buildReachabilitySummary(validation: ItemSourceValidation): string {
        switch (validation.reachability_status) {
            case 'reachable':
                return 'Reachability: reachable.';
            case 'broken':
                return 'Reachability: broken link.';
            case 'unknown':
            default:
                return 'Reachability: automated check was inconclusive.';
        }
    }

    private buildAccuracySummary(validation: ItemSourceValidation): string {
        switch (validation.accuracy_status) {
            case 'accurate':
                return 'Source accuracy: accurate.';
            case 'generic':
                return 'Source accuracy: too generic.';
            case 'weak':
                return 'Source accuracy: weak.';
            case 'unknown':
            default:
                return 'Source accuracy: unknown.';
        }
    }

    private resolveReachabilityStatus(
        baseReachabilityStatus: ItemSourceValidation['reachability_status'],
        pageContent: string,
    ): ItemSourceValidation['reachability_status'] {
        if (baseReachabilityStatus !== 'unknown') {
            return baseReachabilityStatus;
        }

        if (pageContent.trim().length > 100) {
            return 'reachable';
        }

        return 'unknown';
    }

    private areHealthStatesEqual(previous: ItemHealth | undefined, next: ItemHealth): boolean {
        if (!previous) {
            return false;
        }

        return (
            previous.status === next.status &&
            previous.status_code === next.status_code &&
            previous.message === next.message &&
            previous.failure_count === next.failure_count &&
            previous.checked_via === next.checked_via
        );
    }

    private sanitizePromptVariable(value: string, maxLength: number): string {
        return value
            .replace(/\r?\n|\r/g, ' ')
            .replace(/\[INST\]|\[\/INST\]|<\|im_start\|>|<\|im_end\|>|<\|system\|>/gi, '')
            .slice(0, maxLength);
    }

    private async loadChecker(): Promise<CheckLinksFn> {
        try {
            const module = (await import('check-links')) as { default: CheckLinksFn };
            return module.default;
        } catch (error) {
            throw new Error(
                `Failed to load check-links module: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    private buildManualCheckCacheKey(workId: string, itemSlug: string): string {
        return `item-source-check:${workId}:${itemSlug}`;
    }
}
