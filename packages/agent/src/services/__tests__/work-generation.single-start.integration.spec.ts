// `p-map` (ESM-only) comes with these services. The tests pass their own stand-ins to the constructor.
jest.mock('@src/generators/data-generator/data-generator.service', () => ({
    DataGeneratorService: class {},
}));
jest.mock('@src/generators/markdown-generator/markdown-generator.service', () => ({
    MarkdownGeneratorService: class {},
}));
jest.mock('@src/generators/website-generator/website-generator.service', () => ({
    WebsiteGeneratorService: class {},
}));
jest.mock('@src/generators/website-generator/website-update.service', () => ({
    WebsiteUpdateService: class {},
}));

import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { agentTestDatabaseEngines } from '@src/database/__tests__/agent-database-engines.test-helpers';
import { WorkRepository } from '@src/database/repositories/work.repository';
import { GenerateStatusType } from '@src/entities/types';
import { User } from '@src/entities/user.entity';
import type { WorkSchedule } from '@src/entities/work-schedule.entity';
import { Work } from '@src/entities/work.entity';
import { GENERATION_START_LEASE_MS } from '@src/works/generation-start';
import { WorkGenerationService } from '../work-generation.service';

const NADIA = '11111111-1111-4111-8111-111111111111';
const PLANTS = '33333333-3333-4333-8333-333333333333';
const nadia = { id: NADIA, username: 'nadia' } as User;

const LAST_RUN = {
    generateStatus: { status: GenerateStatusType.ERROR, error: 'The search provider is away' },
    generationStartedAt: new Date('2026-12-20T09:00:00.000Z'),
    generationProgressedAt: new Date('2026-12-20T09:05:00.000Z'),
    generationFinishedAt: new Date('2026-12-20T09:06:00.000Z'),
};

describe.each(agentTestDatabaseEngines())(
    'WorkGenerationService, one run at a time ($name)',
    ({ options }) => {
        let dataSource: DataSource;
        let works: WorkRepository;
        let dispatch: jest.Mock;
        let createEntry: jest.Mock;
        let getConfig: jest.Mock;
        let checkProviders: jest.Mock;
        let readPluginConfig: jest.Mock;
        let syncWork: jest.Mock;
        let finalizeScheduleRun: jest.Mock;

        beforeAll(async () => {
            dataSource = new DataSource(options);
            await dataSource.initialize();
            const users = dataSource.getRepository(User);
            await users.save(
                users.create({
                    id: NADIA,
                    username: 'nadia',
                    email: 'nadia@example.com',
                    password: 'x',
                }),
            );
            works = new WorkRepository(dataSource.getRepository(Work));
        });

        afterAll(async () => {
            await dataSource.destroy();
        });

        beforeEach(async () => {
            const repository = dataSource.getRepository(Work);
            await repository.delete({ id: PLANTS });
            await repository.insert({
                id: PLANTS,
                userId: NADIA,
                name: 'Plants',
                slug: 'plants',
                description: 'Plants for a north window',
                ...LAST_RUN,
            });
            dispatch = jest.fn().mockResolvedValue('run-1');
            createEntry = jest.fn(async () => ({ id: 'history-1', startedAt: new Date() }));
            getConfig = jest.fn().mockResolvedValue({
                metadata: { last_request_data: { name: 'Plants', prompt: 'Plants' } },
            });
            checkProviders = jest.fn().mockResolvedValue(undefined);
            readPluginConfig = jest.fn().mockResolvedValue({ config: {}, pluginConfig: {} });
            syncWork = jest.fn().mockResolvedValue({ success: true });
            finalizeScheduleRun = jest.fn().mockResolvedValue(undefined);
        });

        /** Each call is one server: they share the database, the queue and the Git host, nothing else. */
        function server(): WorkGenerationService {
            const none = {} as never;
            return new WorkGenerationService(
                { getConfig } as never,
                none, // markdownGenerator
                none, // websiteGenerator
                none, // websiteUpdateService
                none, // itemSubmissionService
                works,
                { emit: jest.fn() } as never,
                {
                    createEntry,
                    updateEntry: jest.fn().mockResolvedValue(undefined),
                    findLatestInProgressByWork: jest.fn().mockResolvedValue(null),
                } as never,
                {
                    ensureCanEdit: async (id: string) => ({
                        work: await works.findByIdForAccess(id),
                    }),
                    hasAccess: async () => true,
                } as never,
                {
                    finalizeScheduleRun,
                    pauseSchedule: jest.fn().mockResolvedValue(undefined),
                    validateRunEntitlement: jest.fn().mockResolvedValue(true),
                } as never,
                { syncWork } as never,
                none, // userRepository
                none, // screenshotFacade
                none, // aiFacade
                none, // contentExtractorFacade
                {
                    validateSelectedProviders: checkProviders,
                    validateFormSchemaPlugins: jest.fn().mockResolvedValue(undefined),
                    processFormConfig: readPluginConfig,
                } as never,
                { enablePluginForWork: jest.fn() } as never,
                { isPluginEnabledForScope: jest.fn().mockResolvedValue(true) } as never,
                { dispatchWorkGeneration: dispatch, cancelWorkGeneration: jest.fn() } as never,
            );
        }

        const generate = (on = server()) =>
            on.generateItems(PLANTS, { name: 'Plants', prompt: 'Plants' } as never, nadia, false);
        const update = (on = server()) =>
            on.updateItemsGenerator({
                workId: PLANTS,
                updateDto: {},
                user: nadia,
                awaitCompletion: false,
            });
        const STARTS = [
            ['generate', generate],
            ['update', update],
        ] as const;

        const storedRun = async () => {
            const work = await works.findById(PLANTS);
            return {
                generateStatus: work!.generateStatus,
                generationStartedAt: work!.generationStartedAt,
                generationProgressedAt: work!.generationProgressedAt,
                generationFinishedAt: work!.generationFinishedAt,
            };
        };
        const isRunning = async () =>
            (await storedRun()).generateStatus?.status === GenerateStatusType.GENERATING;

        const refusal = expect.objectContaining({
            message: 'Work "Plants" already has a generation in progress',
            response: expect.objectContaining({ statusCode: 409, code: 'GenerationInProgress' }),
        });

        /** Holds the slow steps before a run until `open` is called. */
        function gate() {
            let open = () => {};
            const opened = new Promise<void>((resolve) => {
                open = resolve;
            });
            let arrive = () => {};
            const arrived = new Promise<void>((resolve) => {
                arrive = resolve;
            });
            readPluginConfig.mockImplementationOnce(async () => {
                arrive();
                await opened;
                return { config: {}, pluginConfig: {} };
            });
            return { open, arrived };
        }

        it.each(STARTS)(
            '%s: two servers asked at the same moment start one run',
            async (_, start) => {
                const answers = await Promise.allSettled([start(server()), start(server())]);

                expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
                const refused = answers.find(({ status }) => status === 'rejected');
                expect((refused as PromiseRejectedResult).reason).toEqual(refusal);
                expect(createEntry).toHaveBeenCalledTimes(1);
                expect(dispatch).toHaveBeenCalledTimes(1);
            },
        );

        it.each(STARTS)('%s: refuses a second press while the first prepares', async (_, start) => {
            const { open, arrived } = gate();
            const first = start();
            await arrived;

            await expect(start()).rejects.toEqual(refusal);
            open();
            await expect(first).resolves.toMatchObject({ status: 'pending' });
            expect(dispatch).toHaveBeenCalledTimes(1);
        });

        it('tells each of four starts at once which provider is missing', async () => {
            const missing = new BadRequestException({ providerErrors: { search: 'Not set up' } });
            checkProviders.mockRejectedValue(missing);

            const answers = await Promise.allSettled([1, 2, 3, 4].map(() => generate(server())));

            expect(answers).toEqual(Array(4).fill({ status: 'rejected', reason: missing }));
            expect(await storedRun()).toEqual(LAST_RUN);
        });

        it('starts the next run once the first has finished', async () => {
            await generate();
            await works.recordGenerationFinishTime(PLANTS, new Date());
            await works.updateGenerateStatus(PLANTS, { status: GenerateStatusType.GENERATED });

            await generate();

            expect(dispatch).toHaveBeenCalledTimes(2);
        });

        describe('gives the work back when the start fails', () => {
            it.each([
                ['generate', 'a provider is not set up', generate, () => checkProviders],
                ['generate', 'a plugin cannot be loaded', generate, () => readPluginConfig],
                ['generate', 'the history cannot be written', generate, () => createEntry],
                ['update', 'a provider is not set up', update, () => checkProviders],
                ['update', 'the Git host is away', update, () => getConfig],
                ['update', 'the history cannot be written', update, () => createEntry],
            ] as const)('%s: %s', async (_, __, start, failingStep) => {
                failingStep().mockRejectedValueOnce(new Error('refused'));

                await expect(start()).rejects.toThrow();

                expect(await storedRun()).toEqual(LAST_RUN);
                expect(dispatch).not.toHaveBeenCalled();
                await expect(start()).resolves.toMatchObject({ status: 'pending' });
            });

            it('also a work that never ran', async () => {
                const never = {
                    generateStatus: null,
                    generationStartedAt: null,
                    generationProgressedAt: null,
                    generationFinishedAt: null,
                };
                await dataSource.getRepository(Work).update(PLANTS, never);
                readPluginConfig.mockRejectedValueOnce(new Error('refused'));

                await expect(generate()).rejects.toThrow('refused');

                expect(await storedRun()).toEqual(never);
                await expect(generate()).resolves.toMatchObject({ status: 'pending' });
            });
        });

        describe('a start that is still being prepared', () => {
            /** The last sign of life of the start, `ms` ago. */
            const silentFor = (ms: number) =>
                dataSource
                    .getRepository(Work)
                    .update(PLANTS, { generationProgressedAt: new Date(Date.now() - ms) });
            const lost = async () => (await works.getLostGenerationStarts()).map(({ id }) => id);
            const LOST = GENERATION_START_LEASE_MS + 1_000;

            it('refuses others while its server gives signs of life', async () => {
                const { open, arrived } = gate();
                const first = generate();
                await arrived;
                await silentFor(GENERATION_START_LEASE_MS - 10_000);

                await expect(generate()).rejects.toEqual(refusal);

                expect(await lost()).toEqual([]);
                open();
                await expect(first).resolves.toMatchObject({ status: 'pending' });
            });

            it('gives those signs however long the preparation takes', async () => {
                jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
                try {
                    const { open, arrived } = gate();
                    const first = generate();
                    await arrived;
                    await jest.advanceTimersByTimeAsync(10 * GENERATION_START_LEASE_MS);

                    expect(await lost()).toEqual([]);
                    await expect(generate()).rejects.toEqual(refusal);
                    open();
                    await expect(first).resolves.toMatchObject({ status: 'pending' });
                    expect(dispatch).toHaveBeenCalledTimes(1);
                } finally {
                    jest.useRealTimers();
                }
            });

            it.each(STARTS)('%s: takes over from a server that stopped', async (_, start) => {
                const { arrived } = gate();
                void generate();
                await arrived;
                await silentFor(LOST);

                await expect(start()).resolves.toMatchObject({ status: 'pending' });

                expect(dispatch).toHaveBeenCalledTimes(1);
            });

            it('starts nothing itself when it wakes up after somebody took over', async () => {
                const { open, arrived } = gate();
                const first = generate();
                await arrived;
                await silentFor(LOST);
                await generate();
                const taken = await storedRun();
                open();

                await expect(first).rejects.toThrow('was stopped before it started');

                expect(createEntry).toHaveBeenCalledTimes(1);
                expect(dispatch).toHaveBeenCalledTimes(1);
                expect(await storedRun()).toEqual(taken);
            });

            it('leaves no trace of the lost start when the next one is refused', async () => {
                const { arrived } = gate();
                void generate();
                await arrived;
                await silentFor(LOST);
                readPluginConfig.mockRejectedValueOnce(new Error('refused'));

                await expect(generate()).rejects.toThrow('refused');

                expect(await storedRun()).toEqual(LAST_RUN);
            });

            describe('and the clean-up', () => {
                beforeEach(async () => {
                    const { arrived } = gate();
                    void generate();
                    await arrived;
                    await silentFor(LOST);
                });

                it('puts back what the work said before', async () => {
                    const [work] = await works.getLostGenerationStarts();

                    await works.undoLostGenerationStart(work);

                    expect(await storedRun()).toEqual(LAST_RUN);
                    expect(await lost()).toEqual([]);
                });

                it('leaves a start alone that took over in the meantime', async () => {
                    const [work] = await works.getLostGenerationStarts();
                    await generate();
                    const taken = await storedRun();

                    await works.undoLostGenerationStart(work);

                    expect(await storedRun()).toEqual(taken);
                });

                it('leaves a start alone that gave a sign of life in the meantime', async () => {
                    const [work] = await works.getLostGenerationStarts();
                    await silentFor(0);

                    await works.undoLostGenerationStart(work);

                    expect(await isRunning()).toBe(true);
                });
            });

            it('can be freed at once with Cancel', async () => {
                const { arrived } = gate();
                void generate();
                await arrived;

                await server().cancelGeneration(PLANTS, nadia);

                expect(await isRunning()).toBe(false);
                await expect(generate()).resolves.toMatchObject({ status: 'pending' });
            });
        });

        it('never takes a run for a lost start', async () => {
            await generate();
            await dataSource
                .getRepository(Work)
                .update(PLANTS, { generationProgressedAt: new Date(Date.now() - 3_600_000) });

            await expect(generate()).rejects.toEqual(refusal);

            expect(await works.getLostGenerationStarts()).toEqual([]);
        });

        it('starts nothing once somebody cancelled during the preparation', async () => {
            const { open, arrived } = gate();
            const first = generate();
            await arrived;
            await server().cancelGeneration(PLANTS, nadia);
            open();

            await expect(first).rejects.toThrow('was stopped before it started');

            expect(createEntry).not.toHaveBeenCalled();
            expect(dispatch).not.toHaveBeenCalled();
            expect((await storedRun()).generateStatus?.status).toBe(GenerateStatusType.CANCELLED);
        });

        describe('a due schedule', () => {
            /** The dispatcher loads only these columns of the work. */
            const dueWork = { id: PLANTS, name: 'Plants', slug: 'plants', userId: NADIA };
            const upstream = { type: 'data_repo', url: 'https://github.com/example/plants' };
            const runDue = (work: object) =>
                server().runScheduledUpdate({
                    id: 'schedule-1',
                    workId: PLANTS,
                    user: nadia,
                    work,
                } as unknown as WorkSchedule);
            const DUE = [
                ['an update', dueWork, () => dispatch],
                ['a sync', { ...dueWork, sourceRepository: upstream }, () => syncWork],
            ] as const;

            it.each(DUE)('skips %s while a generation runs', async (_, work, run) => {
                await generate();
                run().mockClear();

                await expect(runDue(work)).resolves.toMatchObject({ status: 'skipped' });

                expect(run()).not.toHaveBeenCalled();
                expect(finalizeScheduleRun).toHaveBeenCalledWith('schedule-1', {
                    status: 'skipped',
                    reason: 'Work already has a generation in progress',
                });
                expect(await isRunning()).toBe(true);
            });

            it.each(DUE)('runs %s when the work is free', async (_, work, run) => {
                await runDue(work);

                expect(run()).toHaveBeenCalledTimes(1);
            });
        });
    },
);
