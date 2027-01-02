// The capture itself has its own spec (`work-generation.service.spec.ts`), and its module loads
// every generator: here it is a double.
jest.mock('../work-generation.service', () => ({ WorkGenerationService: class {} }));

import { ConflictException, ForbiddenException, Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { ActivityLogService } from '../../activity-log/activity-log.service';
import type { DistributedTaskLockService } from '../../cache/distributed-task-lock.service';
import { ActivityStatus } from '../../entities/activity-log.types';
import { GenerateStatusType } from '../../entities/types';
import type { User } from '../../entities/user.entity';
import type { Work } from '../../entities/work.entity';
import { WorkItemsSavedEvent } from '../../events/work-items-saved.event';
import type { ScreenshotFacadeService } from '../../facades/screenshot.facade';
import { ItemPicturesCaptureService } from '../item-pictures-capture.service';
import type { BackgroundImageCapture, WorkGenerationService } from '../work-generation.service';
import type { WorkOwnershipService } from '../work-ownership.service';

const user = { id: 'editor-1' } as User;

function captured(slug: string) {
    return {
        itemSlug: slug,
        primaryImage: `https://cdn.example/${slug}.png`,
        source: 'screenshot',
        saved: true,
    };
}

function unreachable(slug: string) {
    return { itemSlug: slug, primaryImage: null, source: 'screenshot', error: 'timeout' };
}

describe('ItemPicturesCaptureService', () => {
    let ownershipService: { ensureCanEdit: jest.Mock };
    let workGeneration: { bulkCaptureImages: jest.Mock };
    let screenshotFacade: { hasProviderFor: jest.Mock };
    let eventEmitter: { emit: jest.Mock };
    let activityLog: { log: jest.Mock; updateStatus: jest.Mock };
    let heldLocks: Set<string>;

    function buildWork(overrides: Record<string, unknown> = {}): Work {
        return {
            id: 'work-1',
            name: 'Best Tools',
            slug: 'best-tools',
            generateStatus: { status: GenerateStatusType.GENERATED },
            ...overrides,
        } as unknown as Work;
    }

    /** One lock per key, as the table behind the real one gives. */
    const taskLock = {
        async runExclusive(
            key: string,
            task: () => Promise<unknown>,
            options: { onLocked?: () => void },
        ) {
            if (heldLocks.has(key)) {
                options.onLocked?.();
                return { acquired: false };
            }
            heldLocks.add(key);
            try {
                return { acquired: true, result: await task() };
            } finally {
                heldLocks.delete(key);
            }
        },
    };

    function buildService(): ItemPicturesCaptureService {
        return new ItemPicturesCaptureService(
            ownershipService as unknown as WorkOwnershipService,
            workGeneration as unknown as WorkGenerationService,
            screenshotFacade as unknown as ScreenshotFacadeService,
            taskLock as unknown as DistributedTaskLockService,
            eventEmitter as unknown as EventEmitter2,
            activityLog as unknown as ActivityLogService,
        );
    }

    async function backgroundRun(): Promise<void> {
        for (let turn = 0; turn < 5; turn += 1) {
            await new Promise((resolve) => setImmediate(resolve));
        }
    }

    beforeEach(() => {
        heldLocks = new Set();
        ownershipService = { ensureCanEdit: jest.fn().mockResolvedValue({ work: buildWork() }) };
        workGeneration = {
            bulkCaptureImages: jest.fn(
                async (_id, _request, _user, background: BackgroundImageCapture) => {
                    background.onSaved();
                    return {
                        status: 'partial',
                        results: [captured('flowpilot'), captured('taskloom'), unreachable('gone')],
                        totalProcessed: 3,
                        successCount: 2,
                        errorCount: 1,
                        savedCount: 2,
                    };
                },
            ),
        };
        screenshotFacade = { hasProviderFor: jest.fn().mockResolvedValue(true) };
        eventEmitter = { emit: jest.fn() };
        activityLog = {
            log: jest.fn().mockResolvedValue({ id: 'activity-1' }),
            updateStatus: jest.fn().mockResolvedValue({}),
        };
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('answers at once and closes the activity entry with what was saved', async () => {
        const answer = await buildService().start('work-1', user, {
            mode: 'missing',
            background: true,
        });
        expect(answer).toMatchObject({ status: 'started', activityId: 'activity-1' });

        await backgroundRun();

        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({ workId: 'work-1', status: ActivityStatus.IN_PROGRESS }),
        );
        expect(activityLog.updateStatus).toHaveBeenCalledWith(
            'activity-1',
            ActivityStatus.COMPLETED,
            expect.objectContaining({ mode: 'missing', savedCount: 2, errorCount: 1 }),
            {
                action: 'items.images_captured',
                summary: '2 pictures added, 1 page could not be captured',
            },
        );
        expect(eventEmitter.emit).toHaveBeenCalledWith(
            WorkItemsSavedEvent.EVENT_NAME,
            new WorkItemsSavedEvent('work-1'),
        );
    });

    it('refuses the second of two starts, and allows one again after the first ended', async () => {
        let endFirst: (report: unknown) => void = () => undefined;
        workGeneration.bulkCaptureImages.mockReturnValueOnce(
            new Promise((resolve) => {
                endFirst = resolve;
            }),
        );
        const service = buildService();

        await service.start('work-1', user, { mode: 'missing' });
        await expect(service.start('work-1', user, { mode: 'missing' })).rejects.toThrow(
            ConflictException,
        );
        expect(workGeneration.bulkCaptureImages).toHaveBeenCalledTimes(1);

        endFirst({ status: 'success', results: [], totalProcessed: 0, errorCount: 0 });
        await backgroundRun();
        await expect(service.start('work-1', user, { mode: 'missing' })).resolves.toMatchObject({
            status: 'started',
        });
    });

    it('says that no screenshot plugin is on instead of starting', async () => {
        screenshotFacade.hasProviderFor.mockResolvedValue(false);

        await expect(
            buildService().start('work-1', user, { mode: 'missing' }),
        ).rejects.toMatchObject({
            message: expect.stringContaining('No screenshot plugin is on for this Work'),
            response: { statusCode: 400, code: 'NO_SCREENSHOT_PLUGIN' },
        });
        expect(workGeneration.bulkCaptureImages).not.toHaveBeenCalled();
        expect(activityLog.log).not.toHaveBeenCalled();
    });

    it('waits for a generation of the Work to end', async () => {
        const work = buildWork({ generateStatus: { status: GenerateStatusType.GENERATING } });
        ownershipService.ensureCanEdit.mockResolvedValue({ work });

        await expect(buildService().start('work-1', user, { mode: 'missing' })).rejects.toThrow(
            ConflictException,
        );
        expect(workGeneration.bulkCaptureImages).not.toHaveBeenCalled();
    });

    it('starts nothing for somebody who may not edit the Work', async () => {
        ownershipService.ensureCanEdit.mockRejectedValue(new ForbiddenException());

        await expect(buildService().start('work-1', user, { mode: 'missing' })).rejects.toThrow(
            ForbiddenException,
        );
        expect(screenshotFacade.hasProviderFor).not.toHaveBeenCalled();
    });

    it('captures only items without a picture unless `all` was asked for', async () => {
        await buildService().start('work-1', user, { background: true } as never);
        await backgroundRun();

        expect(workGeneration.bulkCaptureImages).toHaveBeenCalledWith(
            'work-1',
            { mode: 'missing' },
            user,
            expect.anything(),
        );
    });

    it('starts without the id of an entry the activity log could not take', async () => {
        activityLog.log.mockRejectedValueOnce(new Error('database is locked'));

        const answer = await buildService().start('work-1', user, { mode: 'missing' });
        await backgroundRun();

        expect(answer).toEqual({ status: 'started', message: expect.any(String) });
        expect(workGeneration.bulkCaptureImages).toHaveBeenCalledTimes(1);
    });

    it('says what most pages failed with, without the keys in it', async () => {
        const isSpent = 'Monthly budget cap reached for this Work.';
        const refused = 'GET https://shots.example/take?access_key=k-123456789 answered 400';
        const report = (errors: string[]) => ({
            status: 'error',
            results: errors.map((error, index) => ({ ...unreachable(`item-${index}`), error })),
            totalProcessed: errors.length,
            successCount: 0,
            errorCount: errors.length,
            savedCount: 0,
            stoppedEarly: true,
        });
        const detailsOfLastRun = () => activityLog.updateStatus.mock.lastCall?.[2];

        workGeneration.bulkCaptureImages.mockResolvedValueOnce(
            report(['timeout', isSpent, isSpent]),
        );
        await buildService().start('work-1', user, { mode: 'missing' });
        await backgroundRun();
        expect(detailsOfLastRun()).toMatchObject({ errorCount: 3, mainError: isSpent });

        workGeneration.bulkCaptureImages.mockResolvedValueOnce(report([refused]));
        await buildService().start('work-1', user, { mode: 'missing' });
        await backgroundRun();
        expect(detailsOfLastRun().mainError).toContain('answered 400');
        expect(detailsOfLastRun().mainError).not.toContain('k-123456789');
    });

    it('records a run that broke off as failed', async () => {
        workGeneration.bulkCaptureImages.mockRejectedValue(new Error('The repository is gone'));

        await buildService().start('work-1', user, { mode: 'missing' });
        await backgroundRun();

        expect(activityLog.updateStatus).toHaveBeenCalledWith(
            'activity-1',
            ActivityStatus.FAILED,
            expect.objectContaining({ message: 'The repository is gone' }),
            { action: 'items.images_capture_failed', summary: 'Capturing item pictures failed' },
        );
        expect(heldLocks.size).toBe(0);
    });
});
