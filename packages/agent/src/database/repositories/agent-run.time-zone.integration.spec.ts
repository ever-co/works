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

    async function queuedRun(waitedMs: number, offset: number): Promise<string> {
        jest.mocked(databaseClockOffsetMs).mockResolvedValue(offset);
        const repository = dataSource.getRepository(AgentRun);
        const run = await repository.save(
            repository.create({
                userId: '11111111-1111-4111-8111-111111111111',
                agentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                triggerKind: 'task',
                status: 'queued',
                createdAt: ago(waitedMs - offset),
            }),
        );
        return run.id;
    }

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
});
