import {
    BadRequestException,
    ConflictException,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import pMap from 'p-map';
import type { ItemData } from '@ever-works/contracts';
import type { FacadeOptions } from '@ever-works/plugin';
import type { Work } from '@src/entities/work.entity';
import type { User } from '@src/entities/user.entity';
import type { ActivityLog } from '@src/entities/activity-log.entity';
import { GenerateStatusType } from '@src/entities/types';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
import { WorkItemsSavedEvent } from '../events/work-items-saved.event';
import { AiFacadeService } from '../facades/ai.facade';
import { ContentExtractorFacadeService } from '../facades/content-extractor.facade';
import { GitFacadeService, type GitFacadeOptions } from '../facades/git.facade';
import { DataRepository } from '../generators/data-generator/data-repository';
import {
    indexRelationTargets,
    type RelationTargets,
} from '../generators/data-generator/item-relations';
import {
    RELATIONS_FILL_PROMPT,
    addFoundRelations,
    buildRelationsFillVariables,
    foundRelationsSchema,
    selectItemsToFill,
    type FoundRelations,
    type RelationsFillSelection,
} from '../generators/data-generator/item-relations-fill';
import { assertNotRepositoryWork } from '../works/repository-work-guard';
import { assertNotAppWork } from '../works/app-work-guard';
import { isNonFastForwardPushError } from '../utils/git-push.utils';
import { WorkOwnershipService } from './work-ownership.service';
import { normalizeGeneratorError } from './utils/error.utils';

/** Pages read at the same time. */
const READ_CONCURRENCY = 4;

/**
 * Items read between two commits. A long run saves its progress as it goes,
 * without pushing (and rebuilding the site) once per item.
 */
export const RELATIONS_FILL_BATCH_SIZE = 100;

/** How often a batch is written again when somebody else pushed to the repository first. */
const SAVE_ATTEMPTS = 3;

const RELATIONS_FILL_ACTION = 'relations fill';

export interface ItemRelationsFillReport {
    /** Items whose page was read and answered. */
    readonly readCount: number;
    /** Items that got at least one relation. */
    readonly changedCount: number;
    /** Relations added in all. */
    readonly addedCount: number;
    /** Items whose page could not be read or whose answer failed. */
    readonly failedCount: number;
    /** The run stopped before its last item: no item of a whole batch could be read. */
    readonly stoppedEarly: boolean;
}

export interface ItemRelationsFillStarted {
    readonly status: 'started';
    readonly message: string;
}

/** What an item's page states, `null` when the page could not be read or its answer failed. */
interface ItemFillOutcome {
    readonly slug: string;
    readonly found: FoundRelations['relations'] | null;
}

interface SavedBatch {
    readonly changedCount: number;
    readonly addedCount: number;
    /** Items whose relations were found but could not be written. */
    readonly failedCount: number;
}

interface FillContext {
    readonly work: Work;
    readonly targets: RelationTargets;
    readonly facadeOptions: FacadeOptions;
}

interface FillActivity {
    readonly action: string;
    readonly status: ActivityStatus;
    readonly summary: string;
    readonly details: Record<string, unknown>;
}

/** The lock that keeps one fill per Work at a time, across API replicas. */
export function relationsFillLockKey(workId: string): string {
    return `item-relations-fill:${workId}`;
}

/**
 * Fills `relations` on the items of an existing Work without regenerating
 * them (spec `item-relations-fill`). Each selected item's own page is read
 * and the Work's AI provider is asked which links to other products it
 * states; the answer goes through `mergeItemRelations`, so relations the
 * YAML has stay as written and a run only adds. Changed items are committed
 * to the data repository's default branch, as the source check does.
 */
@Injectable()
export class ItemRelationsFillService {
    private readonly logger = new Logger(ItemRelationsFillService.name);

    constructor(
        private readonly ownershipService: WorkOwnershipService,
        private readonly gitFacade: GitFacadeService,
        private readonly aiFacade: AiFacadeService,
        private readonly contentExtractorFacade: ContentExtractorFacadeService,
        private readonly taskLock: DistributedTaskLockService,
        @Optional() private readonly activityLog?: ActivityLogService,
        @Optional() private readonly eventEmitter?: EventEmitter2,
    ) {}

    /**
     * Check that the user may fill this Work's relations now, then run the
     * fill in the background: a Work with many items takes minutes. The
     * activity log records the start and the result.
     */
    async start(
        workId: string,
        user: User,
        selection: RelationsFillSelection,
    ): Promise<ItemRelationsFillStarted> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, user.id);
        // The fill clones the data repository and commits into it, like the
        // source check and comparisons, so it is refused where they are.
        assertNotRepositoryWork(work, RELATIONS_FILL_ACTION);
        assertNotAppWork(work, RELATIONS_FILL_ACTION);
        this.ensureNotGenerating(work);
        this.ensureAiConfigured();
        await this.ensureNotRunning(work.id);

        void this.runInBackground(work, user, selection);

        return {
            status: 'started',
            message: 'Filling item relations. The activity log shows the result when it ends.',
        };
    }

    /** One fill of the Work's selected items, start to end. */
    async run(
        work: Work,
        user: User,
        selection: RelationsFillSelection,
    ): Promise<ItemRelationsFillReport> {
        // A working copy of its own, cloned fresh: a run that stopped midway
        // may have left uncommitted files in the last one.
        await this.dropCheckout(work);
        try {
            const data = await this.checkOut(work, user);
            const items = await data.getItems();
            const context: FillContext = {
                work,
                targets: indexRelationTargets(items),
                facadeOptions: { userId: user.id, workId: work.id },
            };
            const toRead = selectItemsToFill(items, selection);
            return await this.fillItems(context, user, toRead);
        } finally {
            await this.removeCheckout(work);
        }
    }

    private async fillItems(
        context: FillContext,
        user: User,
        toRead: readonly ItemData[],
    ): Promise<ItemRelationsFillReport> {
        let readCount = 0;
        let changedCount = 0;
        let addedCount = 0;
        let failedCount = 0;
        let stoppedEarly = false;

        for (let start = 0; start < toRead.length; start += RELATIONS_FILL_BATCH_SIZE) {
            const batch = toRead.slice(start, start + RELATIONS_FILL_BATCH_SIZE);
            const outcomes = await pMap(batch, (item) => this.fillItem(context, item), {
                concurrency: READ_CONCURRENCY,
            });
            const read = outcomes.filter((outcome) => outcome.found !== null);
            const saved = await this.saveBatch(context, user, read);
            readCount += read.length - saved.failedCount;
            failedCount += outcomes.length - read.length + saved.failedCount;
            changedCount += saved.changedCount;
            addedCount += saved.addedCount;

            // No page of a whole batch read: the extractor or the AI provider
            // is down, or the budget is spent. Asking the rest would fail too.
            const hasMoreItems = start + RELATIONS_FILL_BATCH_SIZE < toRead.length;
            if (read.length === 0 && hasMoreItems) {
                stoppedEarly = true;
                break;
            }
        }

        return { readCount, changedCount, addedCount, failedCount, stoppedEarly };
    }

    private async fillItem(context: FillContext, item: ItemData): Promise<ItemFillOutcome> {
        try {
            const page = await this.contentExtractorFacade.extractContent(
                item.source_url,
                undefined,
                context.facadeOptions,
            );
            const pageContent = page?.rawContent?.trim();
            // Never guess: no page, no relations.
            if (!pageContent) {
                return { slug: item.slug, found: null };
            }
            const { result } = await this.aiFacade.askJson(
                RELATIONS_FILL_PROMPT,
                foundRelationsSchema,
                {
                    variables: buildRelationsFillVariables(item, pageContent),
                    routing: { complexity: 'simple', autoEscalate: true },
                    temperature: 0,
                },
                context.facadeOptions,
            );
            return { slug: item.slug, found: result.relations };
        } catch (error) {
            this.warnItemNotFilled(context.work, item.slug, error);
            return { slug: item.slug, found: null };
        }
    }

    /**
     * Write what a batch found, commit and push it. Reading the pages of a
     * batch takes minutes, so the checkout is brought up to date first: an item
     * somebody edited meanwhile keeps the edit, and the push is not refused
     * because of it.
     */
    private async saveBatch(
        context: FillContext,
        user: User,
        read: readonly ItemFillOutcome[],
    ): Promise<SavedBatch> {
        const withRelations = read.filter((outcome) => outcome.found?.length);
        if (withRelations.length === 0) {
            return { changedCount: 0, addedCount: 0, failedCount: 0 };
        }
        for (let attempt = 1; ; attempt += 1) {
            const data = await this.checkOut(context.work, user);
            const saved = await this.writeRelations(context, data, withRelations);
            if (saved.changedCount === 0) {
                return saved;
            }
            try {
                await this.commitAndPush(context.work, user, data.dir, saved.changedCount);
                this.tellItemsSaved(context.work.id);
                return saved;
            } catch (error) {
                const canTryAgain = attempt < SAVE_ATTEMPTS && isNonFastForwardPushError(error);
                if (!canTryAgain) {
                    throw error;
                }
                // Somebody pushed between the update and this push. Write the batch
                // again on a fresh clone, without the commit that was refused.
                await this.dropCheckout(context.work);
            }
        }
    }

    private tellItemsSaved(workId: string): void {
        this.eventEmitter?.emit(WorkItemsSavedEvent.EVENT_NAME, new WorkItemsSavedEvent(workId));
    }

    private async writeRelations(
        context: FillContext,
        data: DataRepository,
        outcomes: readonly ItemFillOutcome[],
    ): Promise<SavedBatch> {
        let changedCount = 0;
        let addedCount = 0;
        let failedCount = 0;
        for (const { slug, found } of outcomes) {
            try {
                const item = await data.getItem(slug);
                // Removed since the run started.
                if (!item) {
                    continue;
                }
                const { relations, added } = addFoundRelations(item, found, context.targets);
                if (added > 0) {
                    await data.updateItem(slug, { relations });
                    changedCount += 1;
                    addedCount += added;
                }
            } catch (error) {
                this.warnItemNotFilled(context.work, slug, error);
                failedCount += 1;
            }
        }
        return { changedCount, addedCount, failedCount };
    }

    private warnItemNotFilled(work: Work, slug: string, error: unknown): void {
        this.logger.warn(
            `Could not fill relations of item ${slug} in work ${work.slug}: ${normalizeGeneratorError(error)}`,
        );
    }

    private async commitAndPush(
        work: Work,
        user: User,
        dir: string,
        changedCount: number,
    ): Promise<void> {
        await this.gitFacade.addAll(work.gitProvider, dir);
        await this.gitFacade.commit(
            work.gitProvider,
            dir,
            `chore: add relations to ${describeItemCount(changedCount)}`,
            work.resolveCommitter(user),
        );
        await this.gitFacade.push({ dir }, this.gitOptionsOf(work));
    }

    private async runInBackground(
        work: Work,
        user: User,
        selection: RelationsFillSelection,
    ): Promise<void> {
        const asked = { mode: selection.mode, limit: selection.limit ?? null };
        const activityId = await this.recordStart(work, user, asked);
        try {
            const outcome = await this.taskLock.runExclusive(relationsFillLockKey(work.id), () =>
                this.run(work, user, selection),
            );
            if (!outcome.acquired) {
                await this.recordEnd(activityId, work, user, {
                    action: 'items.relations_fill_skipped',
                    status: ActivityStatus.CANCELLED,
                    summary: 'Item relations were already being filled; this run did not start',
                    details: asked,
                });
                return;
            }
            await this.recordEnd(activityId, work, user, {
                action: 'items.relations_filled',
                status: ActivityStatus.COMPLETED,
                summary: describeReport(outcome.result),
                details: { ...asked, ...outcome.result },
            });
        } catch (error) {
            const message = normalizeGeneratorError(error);
            this.logger.error(`Filling relations failed for work ${work.slug}: ${message}`);
            await this.recordEnd(activityId, work, user, {
                action: 'items.relations_fill_failed',
                status: ActivityStatus.FAILED,
                summary: 'Filling item relations failed',
                details: { ...asked, message },
            });
        }
    }

    /** The id of the entry the end of the run closes, `null` when it could not be recorded. */
    private async recordStart(
        work: Work,
        user: User,
        details: Record<string, unknown>,
    ): Promise<string | null> {
        try {
            const activity = await this.logActivity(work, user, {
                action: 'items.relations_fill_started',
                status: ActivityStatus.IN_PROGRESS,
                summary: 'Started filling item relations',
                details,
            });
            return activity?.id ?? null;
        } catch (error) {
            this.warnNotRecorded(work, error);
            return null;
        }
    }

    /** Close the entry of the start: a second entry would leave the first "in progress" for good. */
    private async recordEnd(
        activityId: string | null,
        work: Work,
        user: User,
        entry: FillActivity,
    ): Promise<void> {
        try {
            if (activityId === null) {
                await this.logActivity(work, user, entry);
                return;
            }
            await this.activityLog?.updateStatus(activityId, entry.status, entry.details, {
                action: entry.action,
                summary: entry.summary,
            });
        } catch (error) {
            this.warnNotRecorded(work, error);
        }
    }

    private async logActivity(
        work: Work,
        user: User,
        entry: FillActivity,
    ): Promise<ActivityLog | undefined> {
        return this.activityLog?.log({
            userId: user.id,
            workId: work.id,
            actionType: ActivityActionType.ITEM_UPDATED,
            action: entry.action,
            status: entry.status,
            summary: entry.summary,
            details: entry.details,
        });
    }

    private warnNotRecorded(work: Work, error: unknown): void {
        this.logger.warn(
            `Could not record the relations fill of work ${work.slug}: ${normalizeGeneratorError(error)}`,
        );
    }

    private ensureNotGenerating(work: Work): void {
        if (work.generateStatus?.status === GenerateStatusType.GENERATING) {
            throw new ConflictException(
                `Work "${work.name}" has a generation in progress. Fill relations once it ends.`,
            );
        }
    }

    private ensureAiConfigured(): void {
        if (!this.aiFacade.isConfigured()) {
            throw new BadRequestException(
                'No AI provider is available to read item pages. Set one up, then fill relations.',
            );
        }
    }

    private async ensureNotRunning(workId: string): Promise<void> {
        if (await this.taskLock.isLocked(relationsFillLockKey(workId))) {
            throw new ConflictException(
                'Item relations are already being filled for this Work. Wait for that run to end.',
            );
        }
    }

    /** The fill's own working copy: cloned when it is not there, brought up to date when it is. */
    private async checkOut(work: Work, user: User): Promise<DataRepository> {
        const dir = await this.gitFacade.cloneOrPull(
            {
                owner: work.getRepoOwner(),
                repo: work.getDataRepo(),
                committer: work.resolveCommitter(user),
                checkoutKey: checkoutKeyOf(work),
                expectExisting: true,
            },
            this.gitOptionsOf(work),
        );
        return DataRepository.create(dir);
    }

    private async dropCheckout(work: Work): Promise<void> {
        await this.gitFacade.removeLocalDir(
            work.gitProvider,
            work.getRepoOwner(),
            work.getDataRepo(),
            checkoutKeyOf(work),
        );
    }

    private async removeCheckout(work: Work): Promise<void> {
        try {
            await this.dropCheckout(work);
        } catch (error) {
            this.logger.warn(
                `Could not remove the relations fill checkout of work ${work.slug}: ${normalizeGeneratorError(error)}`,
            );
        }
    }

    private gitOptionsOf(work: Work): GitFacadeOptions {
        return {
            userId: work.userId,
            providerId: work.gitProvider,
            workId: work.id,
        };
    }
}

function checkoutKeyOf(work: Work): string {
    return `work:${work.id}:relations-fill`;
}

function describeItemCount(count: number): string {
    if (count === 1) {
        return '1 item';
    }
    return `${count} items`;
}

function describeRelationCount(count: number): string {
    if (count === 1) {
        return '1 relation';
    }
    return `${count} relations`;
}

/** "Added 12 relations to 5 items; 40 items read; 3 items could not be read". */
export function describeReport(report: ItemRelationsFillReport): string {
    const added = `Added ${describeRelationCount(report.addedCount)} to ${describeItemCount(report.changedCount)}`;
    const read = `${describeItemCount(report.readCount)} read`;
    const parts = [added, read];
    if (report.failedCount > 0) {
        parts.push(`${describeItemCount(report.failedCount)} could not be read`);
    }
    if (report.stoppedEarly) {
        parts.push('stopped early because no page of a whole batch could be read');
    }
    return parts.join('; ');
}
