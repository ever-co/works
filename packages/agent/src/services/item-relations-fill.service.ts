import {
    BadRequestException,
    ConflictException,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import pMap from 'p-map';
import type { ItemData } from '@ever-works/contracts';
import type { FacadeOptions } from '@ever-works/plugin';
import type { Work } from '@src/entities/work.entity';
import type { User } from '@src/entities/user.entity';
import { GenerateStatusType } from '@src/entities/types';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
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
    type RelationsFillSelection,
} from '../generators/data-generator/item-relations-fill';
import { assertNotRepositoryWork } from '../works/repository-work-guard';
import { assertNotAppWork } from '../works/app-work-guard';
import { WorkOwnershipService } from './work-ownership.service';
import { normalizeGeneratorError } from './utils/error.utils';

/** Pages read at the same time. */
const READ_CONCURRENCY = 4;

/**
 * Items read between two commits. A long run saves its progress as it goes,
 * without pushing (and rebuilding the site) once per item.
 */
export const RELATIONS_FILL_BATCH_SIZE = 100;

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

interface ItemFillOutcome {
    readonly read: boolean;
    readonly added: number;
}

interface FillContext {
    readonly work: Work;
    readonly data: DataRepository;
    readonly targets: RelationTargets;
    readonly facadeOptions: FacadeOptions;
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
        const owner = work.getRepoOwner();
        const repo = work.getDataRepo();
        const checkoutKey = `work:${work.id}:relations-fill`;
        // A working copy of its own, cloned fresh: a run that stopped midway
        // may have left uncommitted files in the last one.
        await this.gitFacade.removeLocalDir(work.gitProvider, owner, repo, checkoutKey);
        try {
            const dir = await this.gitFacade.cloneOrPull(
                {
                    owner,
                    repo,
                    committer: work.resolveCommitter(user),
                    checkoutKey,
                    expectExisting: true,
                },
                this.gitOptionsOf(work),
            );
            const data = await DataRepository.create(dir);
            const items = await data.getItems();
            const context: FillContext = {
                work,
                data,
                targets: indexRelationTargets(items),
                facadeOptions: { userId: user.id, workId: work.id },
            };
            const toRead = selectItemsToFill(items, selection);
            return await this.fillItems(context, user, toRead);
        } finally {
            await this.removeCheckout(work, owner, repo, checkoutKey);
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
            const read = outcomes.filter((outcome) => outcome.read);
            const changed = read.filter((outcome) => outcome.added > 0);
            readCount += read.length;
            failedCount += outcomes.length - read.length;
            changedCount += changed.length;
            addedCount += changed.reduce((sum, outcome) => sum + outcome.added, 0);

            if (changed.length > 0) {
                await this.commitAndPush(context, user, changed.length);
            }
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
                return { read: false, added: 0 };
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
            const outcome = addFoundRelations(item, result.relations, context.targets);
            if (outcome.added > 0) {
                await context.data.updateItem(item.slug, { relations: outcome.relations });
            }
            return { read: true, added: outcome.added };
        } catch (error) {
            this.logger.warn(
                `Could not fill relations of item ${item.slug} in work ${context.work.slug}: ${normalizeGeneratorError(error)}`,
            );
            return { read: false, added: 0 };
        }
    }

    private async commitAndPush(
        context: FillContext,
        user: User,
        changedCount: number,
    ): Promise<void> {
        const { work, data } = context;
        await this.gitFacade.addAll(work.gitProvider, data.dir);
        await this.gitFacade.commit(
            work.gitProvider,
            data.dir,
            `chore: add relations to ${describeItemCount(changedCount)}`,
            work.resolveCommitter(user),
        );
        await this.gitFacade.push({ dir: data.dir }, this.gitOptionsOf(work));
    }

    private async runInBackground(
        work: Work,
        user: User,
        selection: RelationsFillSelection,
    ): Promise<void> {
        await this.recordActivity(work, user, {
            action: 'items.relations_fill_started',
            status: ActivityStatus.IN_PROGRESS,
            summary: 'Started filling item relations',
            details: { mode: selection.mode, limit: selection.limit ?? null },
        });
        try {
            const outcome = await this.taskLock.runExclusive(relationsFillLockKey(work.id), () =>
                this.run(work, user, selection),
            );
            if (!outcome.acquired) {
                await this.recordActivity(work, user, {
                    action: 'items.relations_fill_skipped',
                    status: ActivityStatus.CANCELLED,
                    summary: 'Item relations were already being filled; this run did not start',
                    details: {},
                });
                return;
            }
            await this.recordActivity(work, user, {
                action: 'items.relations_filled',
                status: ActivityStatus.COMPLETED,
                summary: describeReport(outcome.result),
                details: { ...outcome.result },
            });
        } catch (error) {
            const message = normalizeGeneratorError(error);
            this.logger.error(`Filling relations failed for work ${work.slug}: ${message}`);
            await this.recordActivity(work, user, {
                action: 'items.relations_fill_failed',
                status: ActivityStatus.FAILED,
                summary: 'Filling item relations failed',
                details: { message },
            });
        }
    }

    private async recordActivity(
        work: Work,
        user: User,
        entry: {
            action: string;
            status: ActivityStatus;
            summary: string;
            details: Record<string, unknown>;
        },
    ): Promise<void> {
        if (!this.activityLog) {
            return;
        }
        try {
            await this.activityLog.log({
                userId: user.id,
                workId: work.id,
                actionType: ActivityActionType.ITEM_UPDATED,
                action: entry.action,
                status: entry.status,
                summary: entry.summary,
                details: entry.details,
            });
        } catch (error) {
            this.logger.warn(
                `Could not record the relations fill of work ${work.slug}: ${normalizeGeneratorError(error)}`,
            );
        }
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

    private async removeCheckout(
        work: Work,
        owner: string,
        repo: string,
        checkoutKey: string,
    ): Promise<void> {
        try {
            await this.gitFacade.removeLocalDir(work.gitProvider, owner, repo, checkoutKey);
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
