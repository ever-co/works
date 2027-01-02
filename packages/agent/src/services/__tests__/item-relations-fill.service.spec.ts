// `data-repository` pulls in `fs-extra` and `isomorphic-git`; the fill only
// needs `getItems` / `getItem` / `updateItem` / `dir`, so the factory is a double here.
jest.mock('../../generators/data-generator/data-repository', () => ({
    DataRepository: { create: jest.fn() },
}));

import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { ItemData, ItemRelation } from '@ever-works/contracts';
import { DataRepository } from '../../generators/data-generator/data-repository';
import { ActivityStatus } from '../../entities/activity-log.types';
import { GenerateStatusType } from '../../entities/types';
import { WorkItemsSavedEvent } from '../../events/work-items-saved.event';
import type { Work } from '../../entities/work.entity';
import type { User } from '../../entities/user.entity';
import type { ActivityLogService } from '../../activity-log/activity-log.service';
import type { DistributedTaskLockService } from '../../cache/distributed-task-lock.service';
import type { AiFacadeService } from '../../facades/ai.facade';
import type { ContentExtractorFacadeService } from '../../facades/content-extractor.facade';
import type { GitFacadeService } from '../../facades/git.facade';
import type { WorkOwnershipService } from '../work-ownership.service';
import {
    ItemRelationsFillService,
    RELATIONS_FILL_BATCH_SIZE,
    describeReport,
    relationsFillLockKey,
} from '../item-relations-fill.service';

const dataRepoCreateMock = DataRepository.create as jest.Mock;
const CHECKOUT_DIR = '/tmp/best-tools-data-relations-fill';

function item(slug: string, overrides: Partial<ItemData> = {}): ItemData {
    return {
        name: slug.charAt(0).toUpperCase() + slug.slice(1),
        description: `${slug} description`,
        source_url: `https://${slug}.example`,
        category: 'Workflow',
        tags: [],
        slug,
        ...overrides,
    };
}

function page(text: string) {
    return { url: 'https://page.example', rawContent: text };
}

function answer(relations: Array<{ type: string; name: string; url?: string | null }>) {
    return { result: { relations } };
}

describe('ItemRelationsFillService', () => {
    let ownershipService: { ensureCanEdit: jest.Mock };
    let gitFacade: {
        cloneOrPull: jest.Mock;
        removeLocalDir: jest.Mock;
        addAll: jest.Mock;
        commit: jest.Mock;
        push: jest.Mock;
    };
    let aiFacade: { isConfigured: jest.Mock; askJson: jest.Mock };
    let contentExtractorFacade: { extractContent: jest.Mock };
    let taskLock: { isLocked: jest.Mock; runExclusive: jest.Mock };
    let activityLog: { log: jest.Mock; updateStatus: jest.Mock };
    let eventEmitter: { emit: jest.Mock };
    let dataRepo: {
        dir: string;
        getItems: jest.Mock;
        getItem: jest.Mock;
        updateItem: jest.Mock;
    };
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    const user = { id: 'editor-1' } as User;

    function buildWork(overrides: Record<string, unknown> = {}): Work {
        return {
            id: 'work-1',
            name: 'Best Tools',
            slug: 'best-tools',
            userId: 'owner-1',
            gitProvider: 'github',
            generateStatus: { status: GenerateStatusType.GENERATED },
            getDataRepo: jest.fn().mockReturnValue('best-tools-data'),
            getRepoOwner: jest.fn().mockReturnValue('acme'),
            resolveCommitter: jest
                .fn()
                .mockReturnValue({ name: 'Editor', email: 'editor@example.com' }),
            ...overrides,
        } as unknown as Work;
    }

    function buildService(withActivityLog = true): ItemRelationsFillService {
        let log: typeof activityLog | undefined;
        if (withActivityLog) {
            log = activityLog;
        }
        return new ItemRelationsFillService(
            ownershipService as unknown as WorkOwnershipService,
            gitFacade as unknown as GitFacadeService,
            aiFacade as unknown as AiFacadeService,
            contentExtractorFacade as unknown as ContentExtractorFacadeService,
            taskLock as unknown as DistributedTaskLockService,
            log as unknown as ActivityLogService,
            eventEmitter as unknown as EventEmitter2,
        );
    }

    /**
     * Lets the background run `start` launched finish: every double here resolves at once, so
     * the whole run settles within a few turns of the event loop.
     */
    async function backgroundRun(): Promise<void> {
        for (let turn = 0; turn < 5; turn += 1) {
            await new Promise((resolve) => setImmediate(resolve));
        }
    }

    beforeEach(() => {
        ownershipService = { ensureCanEdit: jest.fn() };
        gitFacade = {
            cloneOrPull: jest.fn().mockResolvedValue(CHECKOUT_DIR),
            removeLocalDir: jest.fn().mockResolvedValue(undefined),
            addAll: jest.fn().mockResolvedValue(undefined),
            commit: jest.fn().mockResolvedValue('sha-1'),
            push: jest.fn().mockResolvedValue(undefined),
        };
        aiFacade = { isConfigured: jest.fn().mockReturnValue(true), askJson: jest.fn() };
        contentExtractorFacade = {
            extractContent: jest.fn().mockResolvedValue(page('A product page.')),
        };
        taskLock = {
            isLocked: jest.fn().mockResolvedValue(false),
            runExclusive: jest.fn(async (_key: string, fn: () => Promise<unknown>) => ({
                acquired: true,
                result: await fn(),
            })),
        };
        activityLog = {
            log: jest.fn().mockResolvedValue({ id: 'activity-1' }),
            updateStatus: jest.fn().mockResolvedValue({}),
        };
        eventEmitter = { emit: jest.fn() };
        dataRepo = {
            dir: CHECKOUT_DIR,
            getItems: jest.fn().mockResolvedValue([]),
            getItem: jest.fn(async (slug: string) => {
                const items: ItemData[] = await dataRepo.getItems();
                return items.find((candidate) => candidate.slug === slug) ?? null;
            }),
            updateItem: jest.fn().mockResolvedValue({}),
        };
        dataRepoCreateMock.mockReset();
        dataRepoCreateMock.mockResolvedValue(dataRepo);
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        warnSpy.mockRestore();
        errorSpy.mockRestore();
    });

    describe('run', () => {
        it("adds the relations an item's own page states and commits them once", async () => {
            const handWritten: ItemRelation = { type: 'built_on', name: 'Streamkit' };
            dataRepo.getItems.mockResolvedValue([
                item('flowpilot'),
                item('taskloom'),
                item('relaybox', { relations: [handWritten] }),
            ]);
            contentExtractorFacade.extractContent.mockImplementation(async (url: string) =>
                page(`Page of ${url}`),
            );
            aiFacade.askJson.mockImplementation(async (_prompt, _schema, options) => {
                if (options.variables.itemName === 'Flowpilot') {
                    return answer([
                        { type: 'integrates_with', name: 'Taskloom', url: null },
                        {
                            type: 'alternative_to',
                            name: 'Gridnote',
                            url: 'https://gridnote.example',
                        },
                    ]);
                }
                return answer([]);
            });

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report).toEqual({
                readCount: 2,
                changedCount: 1,
                addedCount: 2,
                failedCount: 0,
                stoppedEarly: false,
            });
            // Relaybox already has a relation: "missing" mode never reads it.
            expect(contentExtractorFacade.extractContent).toHaveBeenCalledTimes(2);
            expect(contentExtractorFacade.extractContent).toHaveBeenCalledWith(
                'https://flowpilot.example',
                undefined,
                { userId: 'editor-1', workId: 'work-1' },
            );
            expect(aiFacade.askJson.mock.calls[0][2].variables.pageContent).toBe(
                'Page of https://flowpilot.example',
            );
            expect(dataRepo.updateItem).toHaveBeenCalledTimes(1);
            expect(dataRepo.updateItem).toHaveBeenCalledWith('flowpilot', {
                relations: [
                    { type: 'integrates_with', item: 'taskloom', name: 'Taskloom' },
                    { type: 'alternative_to', name: 'Gridnote', url: 'https://gridnote.example' },
                ],
            });
            expect(gitFacade.addAll).toHaveBeenCalledWith('github', CHECKOUT_DIR);
            expect(gitFacade.commit).toHaveBeenCalledTimes(1);
            expect(gitFacade.commit).toHaveBeenCalledWith(
                'github',
                CHECKOUT_DIR,
                'chore: add relations to 1 item',
                { name: 'Editor', email: 'editor@example.com' },
            );
            expect(gitFacade.push).toHaveBeenCalledWith(
                { dir: CHECKOUT_DIR },
                { userId: 'owner-1', providerId: 'github', workId: 'work-1' },
            );
        });

        it('keeps relations the item has as written and adds the new ones after them in "all" mode', async () => {
            const handWritten = { type: 'Built On', name: 'Streamkit', note: 'by hand' };
            dataRepo.getItems.mockResolvedValue([
                item('relaybox', { relations: [handWritten as unknown as ItemRelation] }),
            ]);
            aiFacade.askJson.mockResolvedValue(
                answer([
                    { type: 'built_on', name: 'Streamkit', url: null },
                    { type: 'replaces', name: 'Gridnote', url: null },
                ]),
            );

            await buildService().run(buildWork(), user, { mode: 'all' });

            expect(dataRepo.updateItem).toHaveBeenCalledWith('relaybox', {
                relations: [handWritten, { type: 'replaces', name: 'Gridnote' }],
            });
        });

        it('works in a clean checkout of its own and removes it at the end', async () => {
            await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(gitFacade.cloneOrPull).toHaveBeenCalledWith(
                {
                    owner: 'acme',
                    repo: 'best-tools-data',
                    committer: { name: 'Editor', email: 'editor@example.com' },
                    checkoutKey: 'work:work-1:relations-fill',
                    expectExisting: true,
                },
                { userId: 'owner-1', providerId: 'github', workId: 'work-1' },
            );
            expect(gitFacade.removeLocalDir).toHaveBeenCalledTimes(2);
            expect(gitFacade.removeLocalDir).toHaveBeenLastCalledWith(
                'github',
                'acme',
                'best-tools-data',
                'work:work-1:relations-fill',
            );
        });

        it('never asks the AI about an item whose page could not be read, and commits nothing', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot'), item('taskloom')]);
            contentExtractorFacade.extractContent
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(page('   '));

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(aiFacade.askJson).not.toHaveBeenCalled();
            expect(report.failedCount).toBe(2);
            expect(gitFacade.commit).not.toHaveBeenCalled();
            expect(gitFacade.push).not.toHaveBeenCalled();
        });

        it('keeps going when the answer for one item fails', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot'), item('taskloom')]);
            aiFacade.askJson
                .mockRejectedValueOnce(new Error('provider timeout'))
                .mockResolvedValueOnce(answer([{ type: 'fork_of', name: 'Gridnote', url: null }]));

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report).toMatchObject({ readCount: 1, changedCount: 1, failedCount: 1 });
            expect(dataRepo.updateItem).toHaveBeenCalledWith('taskloom', {
                relations: [{ type: 'fork_of', name: 'Gridnote' }],
            });
        });

        it('tells after each saved batch that the items changed, and only then', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot')]);
            aiFacade.askJson.mockResolvedValueOnce(answer([]));
            await buildService().run(buildWork(), user, { mode: 'missing' });
            expect(eventEmitter.emit).not.toHaveBeenCalled();

            aiFacade.askJson.mockResolvedValueOnce(
                answer([{ type: 'built_on', name: 'Streamkit', url: null }]),
            );
            await buildService().run(buildWork(), user, { mode: 'missing' });
            expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
            expect(eventEmitter.emit).toHaveBeenCalledWith(
                WorkItemsSavedEvent.EVENT_NAME,
                new WorkItemsSavedEvent('work-1'),
            );
        });

        it('leaves the data repository untouched when no page states a relation', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot')]);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'similar_to', name: 'Gridnote', url: null }]),
            );

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report.addedCount).toBe(0);
            expect(dataRepo.updateItem).not.toHaveBeenCalled();
            expect(gitFacade.commit).not.toHaveBeenCalled();
        });

        it('commits once per batch, so a long run keeps what it already found', async () => {
            const items = Array.from({ length: RELATIONS_FILL_BATCH_SIZE + 5 }, (_, index) =>
                item(`tool-${String(index).padStart(3, '0')}`),
            );
            dataRepo.getItems.mockResolvedValue(items);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'integrates_with', name: 'Gridnote', url: null }]),
            );

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report.changedCount).toBe(RELATIONS_FILL_BATCH_SIZE + 5);
            expect(gitFacade.commit).toHaveBeenCalledTimes(2);
            expect(gitFacade.commit.mock.calls[0][2]).toBe(
                `chore: add relations to ${RELATIONS_FILL_BATCH_SIZE} items`,
            );
            expect(gitFacade.commit.mock.calls[1][2]).toBe('chore: add relations to 5 items');
            expect(gitFacade.push).toHaveBeenCalledTimes(2);
        });

        it('writes on an up-to-date checkout, so an item edited during the run keeps the edit', async () => {
            const asRead = item('flowpilot');
            const addedByHand: ItemRelation = { type: 'built_on', name: 'Streamkit' };
            dataRepo.getItems.mockResolvedValue([asRead, item('taskloom')]);
            // The remote as it is once the pages are read: Flowpilot got a relation by hand,
            // Taskloom was removed.
            dataRepo.getItem.mockImplementation(async (slug: string) => {
                expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(2);
                if (slug === 'flowpilot') {
                    return { ...asRead, relations: [addedByHand] };
                }
                return null;
            });
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'replaces', name: 'Gridnote', url: null }]),
            );

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(dataRepo.updateItem.mock.calls).toEqual([
                ['flowpilot', { relations: [addedByHand, { type: 'replaces', name: 'Gridnote' }] }],
            ]);
            expect(report).toMatchObject({ readCount: 2, changedCount: 1, addedCount: 1 });
        });

        it('writes the batch again on a fresh clone when somebody else pushed first', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot')]);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'replaces', name: 'Gridnote', url: null }]),
            );
            gitFacade.push.mockRejectedValueOnce(
                new Error('Push rejected because it was not a simple fast-forward.'),
            );

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report).toMatchObject({ readCount: 1, changedCount: 1, addedCount: 1 });
            expect(gitFacade.push).toHaveBeenCalledTimes(2);
            expect(dataRepo.updateItem).toHaveBeenCalledTimes(2);
            // Before the run, after the refused push, at the end.
            expect(gitFacade.removeLocalDir).toHaveBeenCalledTimes(3);
            // The page is not read, nor the model asked, a second time.
            expect(aiFacade.askJson).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['after three refusals', 'Push rejected because it was not a simple fast-forward.', 3],
            ['at once for any other failure', 'HTTP Error: 403 Forbidden', 1],
        ])('gives up on a push %s', async (_when, message, attempts) => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot')]);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'replaces', name: 'Gridnote', url: null }]),
            );
            gitFacade.push.mockRejectedValue(new Error(message));

            await expect(
                buildService().run(buildWork(), user, { mode: 'missing' }),
            ).rejects.toThrow(message);
            expect(gitFacade.push).toHaveBeenCalledTimes(attempts);
        });

        it('counts an item that could not be written as failed and saves the others', async () => {
            dataRepo.getItems.mockResolvedValue([item('flowpilot'), item('taskloom')]);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'replaces', name: 'Gridnote', url: null }]),
            );
            dataRepo.updateItem.mockRejectedValueOnce(new Error('disk full'));

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(report).toMatchObject({ readCount: 1, changedCount: 1, failedCount: 1 });
            expect(gitFacade.push).toHaveBeenCalledTimes(1);
        });

        it('stops after a whole batch where no page could be read', async () => {
            const items = Array.from({ length: RELATIONS_FILL_BATCH_SIZE * 2 }, (_, index) =>
                item(`tool-${String(index).padStart(3, '0')}`),
            );
            dataRepo.getItems.mockResolvedValue(items);
            contentExtractorFacade.extractContent.mockResolvedValue(null);

            const report = await buildService().run(buildWork(), user, { mode: 'missing' });

            expect(contentExtractorFacade.extractContent).toHaveBeenCalledTimes(
                RELATIONS_FILL_BATCH_SIZE,
            );
            expect(report).toMatchObject({
                readCount: 0,
                failedCount: RELATIONS_FILL_BATCH_SIZE,
                stoppedEarly: true,
            });
        });

        it('removes its checkout even when the clone fails', async () => {
            gitFacade.cloneOrPull.mockRejectedValue(new Error('repository not found'));

            await expect(
                buildService().run(buildWork(), user, { mode: 'missing' }),
            ).rejects.toThrow('repository not found');
            expect(gitFacade.removeLocalDir).toHaveBeenCalledTimes(2);
        });
    });

    describe('start', () => {
        it('checks edit access, starts the fill under the per-Work lock and records the result', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            dataRepo.getItems.mockResolvedValue([item('flowpilot')]);
            aiFacade.askJson.mockResolvedValue(
                answer([{ type: 'built_on', name: 'Streamkit', url: null }]),
            );

            const started = await buildService().start('work-1', user, { mode: 'missing' });
            await backgroundRun();

            expect(started.status).toBe('started');
            expect(ownershipService.ensureCanEdit).toHaveBeenCalledWith('work-1', 'editor-1');
            expect(taskLock.isLocked).toHaveBeenCalledWith(relationsFillLockKey('work-1'));
            expect(taskLock.runExclusive.mock.calls[0][0]).toBe('item-relations-fill:work-1');
            expect(dataRepo.updateItem).toHaveBeenCalledTimes(1);
            expect(activityLog.log).toHaveBeenCalledTimes(1);
            expect(activityLog.log).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 'editor-1',
                    workId: 'work-1',
                    action: 'items.relations_fill_started',
                    status: ActivityStatus.IN_PROGRESS,
                }),
            );
            // The same entry ends the run, so none stays "in progress".
            expect(activityLog.updateStatus.mock.calls).toEqual([
                [
                    'activity-1',
                    ActivityStatus.COMPLETED,
                    expect.objectContaining({ mode: 'missing', addedCount: 1, readCount: 1 }),
                    {
                        action: 'items.relations_filled',
                        summary: 'Added 1 relation to 1 item; 1 item read',
                    },
                ],
            ]);
        });

        it('records the result on its own when the start could not be recorded', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            activityLog.log.mockRejectedValueOnce(new Error('database is down'));

            await buildService().start('work-1', user, { mode: 'missing' });
            await backgroundRun();

            expect(activityLog.updateStatus).not.toHaveBeenCalled();
            expect(activityLog.log.mock.calls.at(-1)[0]).toMatchObject({
                action: 'items.relations_filled',
                status: ActivityStatus.COMPLETED,
            });
        });

        it('records a failed run instead of throwing out of the background', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            gitFacade.cloneOrPull.mockRejectedValue(new Error('repository not found'));

            await buildService().start('work-1', user, { mode: 'missing' });
            await backgroundRun();

            expect(activityLog.updateStatus).toHaveBeenCalledWith(
                'activity-1',
                ActivityStatus.FAILED,
                expect.objectContaining({
                    message:
                        'Repository not found. Please verify the repository exists and try again.',
                }),
                expect.objectContaining({ action: 'items.relations_fill_failed' }),
            );
        });

        it('records a run that lost the lock to another one as skipped', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            taskLock.runExclusive.mockResolvedValue({ acquired: false });

            await buildService().start('work-1', user, { mode: 'missing' });
            await backgroundRun();

            expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
            expect(activityLog.updateStatus).toHaveBeenCalledWith(
                'activity-1',
                ActivityStatus.CANCELLED,
                expect.any(Object),
                expect.objectContaining({ action: 'items.relations_fill_skipped' }),
            );
        });

        it('runs without an activity log', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });

            await buildService(false).start('work-1', user, { mode: 'missing' });
            await backgroundRun();

            expect(gitFacade.cloneOrPull).toHaveBeenCalledTimes(1);
        });

        it('refuses a Work that is generating, and starts nothing', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({
                work: buildWork({ generateStatus: { status: GenerateStatusType.GENERATING } }),
            });

            await expect(
                buildService().start('work-1', user, { mode: 'missing' }),
            ).rejects.toBeInstanceOf(ConflictException);
            expect(taskLock.runExclusive).not.toHaveBeenCalled();
        });

        it('refuses while another fill of the same Work runs', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            taskLock.isLocked.mockResolvedValue(true);

            await expect(
                buildService().start('work-1', user, { mode: 'missing' }),
            ).rejects.toBeInstanceOf(ConflictException);
            expect(taskLock.runExclusive).not.toHaveBeenCalled();
        });

        it('refuses when no AI provider is available', async () => {
            ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork() });
            aiFacade.isConfigured.mockReturnValue(false);

            await expect(
                buildService().start('work-1', user, { mode: 'missing' }),
            ).rejects.toBeInstanceOf(BadRequestException);
            expect(taskLock.runExclusive).not.toHaveBeenCalled();
        });

        it.each(['repo', 'app'])(
            'refuses a "%s" Work, whose repository holds no items',
            async (kind) => {
                ownershipService.ensureCanEdit.mockResolvedValue({ work: buildWork({ kind }) });

                await expect(
                    buildService().start('work-1', user, { mode: 'missing' }),
                ).rejects.toBeInstanceOf(BadRequestException);
                expect(taskLock.runExclusive).not.toHaveBeenCalled();
            },
        );

        it('lets the access refusal through and starts nothing', async () => {
            ownershipService.ensureCanEdit.mockRejectedValue(new Error('Forbidden'));

            await expect(buildService().start('work-1', user, { mode: 'missing' })).rejects.toThrow(
                'Forbidden',
            );
            expect(taskLock.isLocked).not.toHaveBeenCalled();
        });
    });

    describe('describeReport', () => {
        it('says what was added, what was read, what failed and that the run stopped', () => {
            expect(
                describeReport({
                    readCount: 40,
                    changedCount: 5,
                    addedCount: 12,
                    failedCount: 3,
                    stoppedEarly: true,
                }),
            ).toBe(
                'Added 12 relations to 5 items; 40 items read; 3 items could not be read; stopped early because no page of a whole batch could be read',
            );
        });
    });
});
