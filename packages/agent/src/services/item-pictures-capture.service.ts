import {
    BadRequestException,
    ConflictException,
    HttpStatus,
    Injectable,
    Logger,
    Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Work } from '@src/entities/work.entity';
import type { User } from '@src/entities/user.entity';
import { GenerateStatusType } from '@src/entities/types';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { WorkItemsSavedEvent } from '../events/work-items-saved.event';
import { ScreenshotFacadeService } from '../facades/screenshot.facade';
import { assertNotAppWork } from '../works/app-work-guard';
import { assertNotRepositoryWork } from '../works/repository-work-guard';
import { describeCapturedPictures, mainErrorOf } from './item-pictures-report';
import { normalizeGeneratorError } from './utils/error.utils';
import {
    WorkGenerationService,
    type BulkCaptureImagesDto,
    type BulkCaptureImagesResponseDto,
} from './work-generation.service';
import { WorkOwnershipService } from './work-ownership.service';

const PICTURES_CAPTURE_ACTION = 'bulk image capture';

/** The code of the refusal a caller can answer with a way to the plugins. */
export const NO_SCREENSHOT_PLUGIN = 'NO_SCREENSHOT_PLUGIN';

export interface ItemPicturesCaptureStarted {
    readonly status: 'started';
    readonly message: string;
    /** The entry of the activity log that shows the result. Absent when it could not be written. */
    readonly activityId?: string;
}

/** What is known once a run started. */
interface CaptureRun {
    readonly activityId: string | null;
}

interface CaptureActivity {
    readonly action: string;
    readonly status: ActivityStatus;
    readonly summary: string;
    readonly details: Record<string, unknown>;
}

/** The lock that keeps one capture in the background per Work at a time, across API replicas. */
export function picturesCaptureLockKey(workId: string): string {
    return `item-pictures-capture:${workId}`;
}

/**
 * Takes the missing pictures of a Work's items after the request was answered: a Work with many
 * items takes minutes. The capture itself is `WorkGenerationService.bulkCaptureImages`; the
 * activity log records the start and what was saved.
 */
@Injectable()
export class ItemPicturesCaptureService {
    private readonly logger = new Logger(ItemPicturesCaptureService.name);

    constructor(
        private readonly ownershipService: WorkOwnershipService,
        private readonly workGeneration: WorkGenerationService,
        private readonly screenshotFacade: ScreenshotFacadeService,
        private readonly taskLock: DistributedTaskLockService,
        private readonly eventEmitter: EventEmitter2,
        @Optional() private readonly activityLog?: ActivityLogService,
    ) {}

    /** Start a capture, or say why it cannot start: it may not, or one already runs. */
    async start(
        workId: string,
        user: User,
        asked: BulkCaptureImagesDto,
    ): Promise<ItemPicturesCaptureStarted> {
        const { work } = await this.ownershipService.ensureCanEdit(workId, user.id);
        assertNotRepositoryWork(work, PICTURES_CAPTURE_ACTION);
        assertNotAppWork(work, PICTURES_CAPTURE_ACTION);
        this.ensureNotGenerating(work);
        await this.ensureScreenshots(work, user);

        const started = await this.startAlone(work, user, toCaptureRequest(asked));
        if (started === null) {
            throw new ConflictException(
                'Item pictures are already being captured for this Work. Wait for that run to end.',
            );
        }
        const message = 'Capturing item pictures. The activity log shows the result when it ends.';
        if (started.activityId === null) {
            return { status: 'started', message };
        }
        return { status: 'started', message, activityId: started.activityId };
    }

    /**
     * Run a capture while nobody else captures pictures of this Work. Answers as soon as it is
     * known whether it started, not when it ends, so of two starts at once one is refused: `null`.
     */
    private startAlone(
        work: Work,
        user: User,
        request: BulkCaptureImagesDto,
    ): Promise<CaptureRun | null> {
        const asked = { mode: request.mode, itemSlugs: request.itemSlugs ?? null };
        return new Promise((resolve, reject) => {
            const capture = async () => {
                const activityId = await this.recordStart(work, user, asked);
                resolve({ activityId });
                await this.run(work, user, request, activityId);
            };
            this.taskLock
                .runExclusive(picturesCaptureLockKey(work.id), capture, {
                    onLocked: () => resolve(null),
                })
                .catch((error: unknown) => {
                    this.warn(work, 'The lock of the item pictures capture failed', error);
                    reject(error);
                });
        });
    }

    private async run(
        work: Work,
        user: User,
        request: BulkCaptureImagesDto,
        activityId: string | null,
    ): Promise<void> {
        const asked = { mode: request.mode, itemSlugs: request.itemSlugs ?? null };
        try {
            const report = await this.workGeneration.bulkCaptureImages(work.id, request, user, {
                onSaved: () => this.tellItemsSaved(work.id),
            });
            const end = endOfCapture(report, asked);
            this.warnOfErrors(work, end);
            await this.recordEnd(activityId, work, user, end);
        } catch (error) {
            const message = normalizeGeneratorError(error);
            this.logger.error(`Capturing item pictures failed for work ${work.slug}: ${message}`);
            await this.recordEnd(activityId, work, user, {
                action: 'items.images_capture_failed',
                status: ActivityStatus.FAILED,
                summary: 'Capturing item pictures failed',
                details: { ...asked, message },
            });
        }
    }

    /** Nobody waits for the answer that says it page by page. */
    private warnOfErrors(work: Work, end: CaptureActivity): void {
        const { mainError } = end.details;
        if (mainError === undefined) {
            return;
        }
        this.logger.warn(`Item pictures (work ${work.slug}): ${end.summary}. Mostly: ${mainError}`);
    }

    private tellItemsSaved(workId: string): void {
        this.eventEmitter.emit(WorkItemsSavedEvent.EVENT_NAME, new WorkItemsSavedEvent(workId));
    }

    /** The id of the entry the end of the run closes, `null` when it could not be recorded. */
    private async recordStart(
        work: Work,
        user: User,
        details: Record<string, unknown>,
    ): Promise<string | null> {
        try {
            const activity = await this.logActivity(work, user, {
                action: 'items.images_capture_started',
                status: ActivityStatus.IN_PROGRESS,
                summary: 'Started capturing item pictures',
                details,
            });
            return activity?.id ?? null;
        } catch (error) {
            this.warn(work, 'Could not record the start of the item pictures capture', error);
            return null;
        }
    }

    /** Close the entry of the start: a second entry would leave the first "in progress" for good. */
    private async recordEnd(
        activityId: string | null,
        work: Work,
        user: User,
        entry: CaptureActivity,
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
            this.warn(work, 'Could not record the end of the item pictures capture', error);
        }
    }

    private async logActivity(work: Work, user: User, entry: CaptureActivity) {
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

    private warn(work: Work, what: string, error: unknown): void {
        this.logger.warn(`${what} (work ${work.slug}): ${normalizeGeneratorError(error)}`);
    }

    private ensureNotGenerating(work: Work): void {
        if (work.generateStatus?.status === GenerateStatusType.GENERATING) {
            throw new ConflictException(
                `Work "${work.name}" has a generation in progress. Get the pictures once it ends.`,
            );
        }
    }

    private async ensureScreenshots(work: Work, user: User): Promise<void> {
        const hasProvider = await this.screenshotFacade.hasProviderFor({
            userId: user.id,
            workId: work.id,
        });
        if (!hasProvider) {
            throw new BadRequestException({
                statusCode: HttpStatus.BAD_REQUEST,
                code: NO_SCREENSHOT_PLUGIN,
                message:
                    'No screenshot plugin is on for this Work. Turn one on under Plugins, then get the pictures.',
            });
        }
    }
}

/** Only the literal `all` replaces the main picture of an item that has one. */
function toCaptureRequest(asked: BulkCaptureImagesDto): BulkCaptureImagesDto {
    const request: BulkCaptureImagesDto = { mode: 'missing' };
    if (asked.mode === 'all') {
        request.mode = 'all';
    }
    if (Array.isArray(asked.itemSlugs)) {
        request.itemSlugs = asked.itemSlugs;
    }
    return request;
}

function endOfCapture(
    report: BulkCaptureImagesResponseDto,
    asked: Record<string, unknown>,
): CaptureActivity {
    const { totalProcessed, savedCount = 0, errorCount, stoppedEarly = false } = report;
    const details: Record<string, unknown> = {
        ...asked,
        totalProcessed,
        savedCount,
        errorCount,
        stoppedEarly,
    };
    const mainError = mainErrorOf(report);
    if (mainError !== undefined) {
        details.mainError = mainError;
    }
    const summary = describeCapturedPictures(report);
    const hasFailed = report.status === 'error';
    if (hasFailed) {
        return {
            action: 'items.images_capture_failed',
            status: ActivityStatus.FAILED,
            summary,
            details,
        };
    }
    return { action: 'items.images_captured', status: ActivityStatus.COMPLETED, summary, details };
}
