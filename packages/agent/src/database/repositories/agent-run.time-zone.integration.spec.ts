import { DataSource } from 'typeorm';
import { AgentRun } from '@src/entities/agent-run.entity';
import { ENTITIES } from '../_entities-inventory';
import { databaseClockOffsetMs } from '../database-clock';
import { AgentRunRepository } from './agent-run.repository';

jest.mock('../database-clock', () => ({ databaseClockOffsetMs: jest.fn() }));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const SERVERS = [
    { place: 'Bangkok, seven hours ahead of the database', offset: -7 * HOUR },
    { place: 'New York, five hours behind the database', offset: 5 * HOUR },
    { place: 'the time zone of the database', offset: 0 },
];

/** SQLite has no clock of its own, so the tests write `createdAt` the way another database would. */
describe('AgentRunRepository when server and database are in different time zones', () => {
    let dataSource: DataSource;
    let runs: AgentRunRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        // Read-model specs: no parent rows are seeded.
        await dataSource.query('PRAGMA foreign_keys = OFF');
        runs = new AgentRunRepository(dataSource.getRepository(AgentRun));
    });

    afterAll(() => dataSource.destroy());

    beforeEach(() => dataSource.getRepository(AgentRun).clear());

    const ago = (ms: number) => new Date(Date.now() - ms);

    async function queuedRun(
        waitedMs: number,
        offset: number,
        started: Partial<AgentRun> = {},
    ): Promise<string> {
        jest.mocked(databaseClockOffsetMs).mockResolvedValue(offset);
        const repository = dataSource.getRepository(AgentRun);
        const run = await repository.save(
            repository.create({
                userId: '11111111-1111-4111-8111-111111111111',
                agentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                triggerKind: 'task',
                status: 'queued',
                createdAt: ago(waitedMs - offset),
                ...started,
            }),
        );
        return run.id;
    }

    it('keeps the limits to the minute when both are in one time zone', async () => {
        await queuedRun(59 * MINUTE, 0);
        const waiting = await queuedRun(61 * MINUTE, 0);

        const late = await runs.findQueuedTooLong(ago(HOUR), 10);
        const stuck = await runs.findStuckNonTerminal(ago(HOUR), 10);

        expect(late.map((run) => run.id)).toEqual([waiting]);
        expect(stuck.map((run) => run.id)).toEqual([waiting]);
    });

    describe('findQueuedTooLong, with a limit of one hour', () => {
        it.each(SERVERS)('leaves a new run alone on a server in $place', async ({ offset }) => {
            await queuedRun(MINUTE, offset);

            await expect(runs.findQueuedTooLong(ago(HOUR), 10)).resolves.toEqual([]);
        });

        it.each(SERVERS)(
            'finds a run after two hours, with the time it has waited, on a server in $place',
            async ({ offset }) => {
                const id = await queuedRun(2 * HOUR, offset);

                const found = await runs.findQueuedTooLong(ago(HOUR), 10);

                expect(found.map((run) => run.id)).toEqual([id]);
                const waitedMinutes = Math.round(
                    (Date.now() - found[0].createdAt.getTime()) / MINUTE,
                );
                expect(waitedMinutes).toBe(120);
            },
        );
    });

    describe('findStuckNonTerminal, with a limit of six hours', () => {
        const found = async () =>
            (await runs.findStuckNonTerminal(ago(6 * HOUR), 10)).map((run) => run.id);

        it.each(SERVERS)(
            'keeps a new run in the queue on a server in $place',
            async ({ offset }) => {
                await queuedRun(MINUTE, offset);

                await expect(found()).resolves.toEqual([]);
            },
        );

        it.each(SERVERS)(
            'finds a run queued for eight hours on a server in $place',
            async ({ offset }) => {
                const id = await queuedRun(8 * HOUR, offset);

                await expect(found()).resolves.toEqual([id]);
            },
        );

        it.each(SERVERS)(
            'goes by the start of a running run on a server in $place',
            async ({ offset }) => {
                await queuedRun(9 * HOUR, offset, { status: 'running', startedAt: ago(HOUR) });
                const stuck = await queuedRun(9 * HOUR, offset, {
                    status: 'running',
                    startedAt: ago(8 * HOUR),
                });

                await expect(found()).resolves.toEqual([stuck]);
            },
        );
    });
});
