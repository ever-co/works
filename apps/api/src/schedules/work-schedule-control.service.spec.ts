jest.mock('@ever-works/agent/database', () => ({ UserRepository: class UserRepository {} }));
jest.mock('@ever-works/agent/entities', () => ({
    WorkScheduleStatus: { ACTIVE: 'active', PAUSED: 'paused' },
}));
jest.mock('@ever-works/agent/schedules', () => ({
    SCHEDULE_ALREADY_RUNNING: 'SCHEDULE_ALREADY_RUNNING',
    SCHEDULE_CONTROL_UNAVAILABLE: 'SCHEDULE_CONTROL_UNAVAILABLE',
}));
jest.mock('@ever-works/agent/services', () => ({
    WorkGenerationService: class WorkGenerationService {},
    WorkOwnershipService: class WorkOwnershipService {},
    WorkScheduleService: class WorkScheduleService {},
    isGenerating: (work: { generateStatus?: { status?: string } }) =>
        work.generateStatus?.status === 'generating',
}));
jest.mock('../data-sync/data-sync.service', () => ({ DataSyncService: class DataSyncService {} }));

import { ForbiddenException } from '@nestjs/common';
import { DATA_SYNC_ANSWER_MS, WorkScheduleControlService } from './work-schedule-control.service';

const ACTOR = { userId: 'user-1' };
const USER = { id: 'user-1' };
const IDLE_WORK = { id: 'work-1', generateStatus: null };
const BUSY_WORK = { id: 'work-1', generateStatus: { status: 'generating' } };

function build(options: { status?: string; work?: unknown } = {}) {
    const work = options.work ?? IDLE_WORK;
    const schedule = { id: 'ws-1', status: options.status ?? 'active', work };
    const ownership = { ensureCanEdit: jest.fn().mockResolvedValue({ work }) };
    const schedules = {
        getScheduleEntity: jest.fn().mockResolvedValue(schedule),
        updateSchedule: jest.fn().mockResolvedValue({}),
    };
    const generation = {
        runScheduledUpdate: jest.fn().mockResolvedValue(undefined),
        skipOfManualRun: jest.fn().mockResolvedValue(null),
    };
    const dataSync = {
        isLocked: jest.fn().mockResolvedValue(false),
        runDataSync: jest.fn().mockResolvedValue({ status: 'success', stats: {} }),
    };
    const service = new WorkScheduleControlService(
        { findById: jest.fn().mockResolvedValue(USER) } as never,
        ownership as never,
        schedules as never,
        generation as never,
        dataSync as never,
    );
    return { service, schedule, ownership, schedules, generation, dataSync };
}

const refusalOf = async (attempt: Promise<unknown>) => {
    const error = await attempt.catch((err) => err);
    return error.getResponse();
};

describe('WorkScheduleControlService', () => {
    it('starts the update of the Work, the way its own page does', async () => {
        const { service, schedule, generation } = build();
        await service.runUpdate('work-1', ACTOR);
        expect(generation.runScheduledUpdate).toHaveBeenCalledWith(schedule);
    });

    it('hands on why an update would start nothing', async () => {
        const { service, generation } = build();
        const skip = { reason: 'account_cap', record: 'Cap of $5.00', message: 'Not started' };
        generation.skipOfManualRun.mockResolvedValue(skip);
        await expect(service.runUpdate('work-1', ACTOR)).resolves.toEqual(skip);
        expect(generation.runScheduledUpdate).not.toHaveBeenCalled();
    });

    it('starts nothing while the schedule is paused or the Work is being updated', async () => {
        const paused = build({ status: 'paused' });
        expect(await refusalOf(paused.service.runUpdate('work-1', ACTOR))).toMatchObject({
            reasonKey: 'resumeFirst',
        });
        const busy = build({ work: BUSY_WORK });
        expect(await refusalOf(busy.service.runUpdate('work-1', ACTOR))).toMatchObject({
            code: 'SCHEDULE_ALREADY_RUNNING',
        });
        expect(await refusalOf(busy.service.syncData('work-1', ACTOR))).toMatchObject({
            code: 'SCHEDULE_ALREADY_RUNNING',
        });
        expect(paused.generation.runScheduledUpdate).not.toHaveBeenCalled();
        expect(busy.generation.runScheduledUpdate).not.toHaveBeenCalled();
        expect(busy.dataSync.runDataSync).not.toHaveBeenCalled();
    });

    it('asks for the right to change the Work before it runs or syncs', async () => {
        const { service, ownership, generation, dataSync } = build();
        ownership.ensureCanEdit.mockRejectedValue(new ForbiddenException());
        await expect(service.runUpdate('work-1', ACTOR)).rejects.toBeInstanceOf(ForbiddenException);
        await expect(service.syncData('work-1', ACTOR)).rejects.toBeInstanceOf(ForbiddenException);
        expect(generation.runScheduledUpdate).not.toHaveBeenCalled();
        expect(dataSync.runDataSync).not.toHaveBeenCalled();
    });

    it('pauses and resumes through the settings of the Work', async () => {
        const { service, schedules } = build();
        await service.pauseUpdates('work-1', ACTOR);
        expect(schedules.updateSchedule).toHaveBeenLastCalledWith(
            'work-1',
            { enable: false },
            USER,
        );
        await service.resumeUpdates('work-1', ACTOR);
        expect(schedules.updateSchedule).toHaveBeenLastCalledWith('work-1', { enable: true }, USER);
    });

    it('says how the sync went, and that it goes on when it takes long', async () => {
        const { service, dataSync } = build();
        await expect(service.syncData('work-1', ACTOR)).resolves.toEqual({
            outcome: 'synced',
            reason: null,
        });
        dataSync.runDataSync.mockResolvedValueOnce({ status: 'skipped', reason: 'retry-backoff' });
        await expect(service.syncData('work-1', ACTOR)).resolves.toEqual({
            outcome: 'skipped',
            reason: 'retry-backoff',
        });

        jest.useFakeTimers();
        try {
            dataSync.runDataSync.mockReturnValueOnce(new Promise(() => undefined));
            const answer = service.syncData('work-1', ACTOR);
            await jest.advanceTimersByTimeAsync(DATA_SYNC_ANSWER_MS);
            await expect(answer).resolves.toEqual({ outcome: 'started', reason: null });
        } finally {
            jest.useRealTimers();
        }
    });
});
