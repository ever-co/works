import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { UserRepository } from '@ever-works/agent/database';
import { WorkScheduleStatus, type User } from '@ever-works/agent/entities';
import {
    SCHEDULE_ALREADY_RUNNING,
    SCHEDULE_CONTROL_UNAVAILABLE,
    type WorkScheduleControl,
    type WorkSyncAnswer,
} from '@ever-works/agent/schedules';
import {
    isGenerating,
    type ScheduledRunSkip,
    WorkGenerationService,
    WorkOwnershipService,
    WorkScheduleService,
} from '@ever-works/agent/services';
import { DataSyncService } from '../data-sync/data-sync.service';
import type { DataSyncOutcome } from '../data-sync/data-sync.types';

/** How long a person waits for the result of a sync before the page says it goes on. */
export const DATA_SYNC_ANSWER_MS = 10_000;

const SYNC_GOES_ON: WorkSyncAnswer = { outcome: 'started', reason: null };

function syncAnswer(outcome: DataSyncOutcome): WorkSyncAnswer {
    if (outcome.status === 'success') return { outcome: 'synced', reason: null };
    if (outcome.status === 'skipped') return { outcome: 'skipped', reason: outcome.reason };
    return { outcome: 'failed', reason: outcome.errorClass };
}

function alreadyRunning(): ConflictException {
    return new ConflictException({
        code: SCHEDULE_ALREADY_RUNNING,
        message: 'This Work is being updated already.',
    });
}

/**
 * The Schedules page's Run now, Pause and Resume for the schedules a Work
 * owns: the same services, in the same order, as `POST /works/:id/schedule/run`,
 * `PUT /works/:id/schedule` and `POST /works/:id/sync`. Every call needs the
 * right to change the Work, checked here again whatever the page showed.
 */
@Injectable()
export class WorkScheduleControlService implements WorkScheduleControl {
    private readonly logger = new Logger(WorkScheduleControlService.name);

    constructor(
        private readonly users: UserRepository,
        private readonly ownership: WorkOwnershipService,
        private readonly schedules: WorkScheduleService,
        private readonly generation: WorkGenerationService,
        private readonly dataSync: DataSyncService,
    ) {}

    async runUpdate(workId: string, actor: { userId: string }): Promise<ScheduledRunSkip | null> {
        const user = await this.requireUser(actor.userId);
        await this.ownership.ensureCanEdit(workId, user.id);
        const schedule = await this.schedules.getScheduleEntity(workId, user);
        if (schedule.status !== WorkScheduleStatus.ACTIVE) {
            throw new ConflictException({
                code: SCHEDULE_CONTROL_UNAVAILABLE,
                reasonKey: 'resumeFirst',
                message: 'Schedule must be active to run',
            });
        }
        if (schedule.work && isGenerating(schedule.work)) {
            throw alreadyRunning();
        }
        const skip = await this.generation.skipOfManualRun(schedule);
        if (skip) return skip;
        // The update takes minutes, so it goes on after the answer.
        void this.generation.runScheduledUpdate(schedule).catch((error: unknown) => {
            this.logger.error(
                `Failed to run scheduled update for work ${workId}`,
                error instanceof Error ? error.stack : String(error),
            );
        });
        return null;
    }

    async pauseUpdates(workId: string, actor: { userId: string }): Promise<void> {
        const user = await this.requireUser(actor.userId);
        await this.schedules.updateSchedule(workId, { enable: false }, user);
    }

    async resumeUpdates(workId: string, actor: { userId: string }): Promise<void> {
        const user = await this.requireUser(actor.userId);
        await this.schedules.updateSchedule(workId, { enable: true }, user);
    }

    async syncData(workId: string, actor: { userId: string }): Promise<WorkSyncAnswer> {
        const { work } = await this.ownership.ensureCanEdit(workId, actor.userId);
        const isBusy = isGenerating(work) || (await this.dataSync.isLocked(workId));
        if (isBusy) {
            throw alreadyRunning();
        }
        const finished = this.dataSync.runDataSync(workId, 'manual').then(syncAnswer);
        return this.answerInTime(workId, finished);
    }

    /** The result when it is there soon, else that the sync goes on. */
    private async answerInTime(
        workId: string,
        finished: Promise<WorkSyncAnswer>,
    ): Promise<WorkSyncAnswer> {
        let timer: NodeJS.Timeout | undefined;
        const goesOn = new Promise<WorkSyncAnswer>((resolve) => {
            timer = setTimeout(() => resolve(SYNC_GOES_ON), DATA_SYNC_ANSWER_MS);
        });
        try {
            return await Promise.race([finished, goesOn]);
        } finally {
            clearTimeout(timer);
            // A sync that breaks after the answer went out has nobody left to tell.
            finished.catch((error: unknown) => {
                this.logger.warn(`Data sync of work ${workId} failed: ${String(error)}`);
            });
        }
    }

    private async requireUser(userId: string): Promise<User> {
        const user = await this.users.findById(userId);
        if (!user) throw new UnauthorizedException();
        return user;
    }
}
