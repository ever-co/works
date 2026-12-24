import { DataSource } from 'typeorm';
import { AddAttachmentFilenames1798570000000 } from '../1798570000000-AddAttachmentFilenames';

const TABLES = [
    { table: 'agent_attachments', owner: 'agentId' },
    { table: 'task_attachments', owner: 'taskId' },
    { table: 'mission_attachments', owner: 'missionId' },
    { table: 'work_proposal_attachments', owner: 'workProposalId' },
];

/** The name a file was attached under, on in-memory better-sqlite3 (`PRAGMA` reads the real table). */
describe('AddAttachmentFilenames1798570000000', () => {
    let dataSource: DataSource;
    const migration = new AddAttachmentFilenames1798570000000();

    const columns = async (table: string) =>
        (await dataSource.query(`PRAGMA table_info("${table}")`)) as Array<{
            name: string;
            type: string;
            notnull: number;
        }>;
    const columnNames = async (table: string) => (await columns(table)).map(({ name }) => name);
    const run = async (direction: 'up' | 'down') => {
        const runner = dataSource.createQueryRunner();
        try {
            await migration[direction](runner);
        } finally {
            await runner.release();
        }
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [],
            synchronize: false,
        });
        await dataSource.initialize();
        for (const { table, owner } of TABLES) {
            await dataSource.query(
                `CREATE TABLE "${table}" ("id" varchar PRIMARY KEY, "${owner}" varchar NOT NULL, "uploadId" varchar(64) NOT NULL)`,
            );
            await dataSource.query(
                `CREATE UNIQUE INDEX "uq_${table}" ON "${table}" ("${owner}", "uploadId")`,
            );
            await dataSource.query(
                `INSERT INTO "${table}" VALUES ('row-1', 'owner-1', 'upload-1')`,
            );
        }
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it.each(TABLES)(
        'adds the nullable name to $table once, and old rows have none',
        async (each) => {
            await run('up');
            await run('up');
            expect((await columns(each.table)).slice(3)).toEqual([
                expect.objectContaining({ name: 'filename', type: 'varchar(512)', notnull: 0 }),
            ]);
            expect(await dataSource.query(`SELECT * FROM "${each.table}"`)).toEqual([
                { id: 'row-1', [each.owner]: 'owner-1', uploadId: 'upload-1', filename: null },
            ]);
        },
    );

    it('converges a partially applied database', async () => {
        await dataSource.query(`ALTER TABLE "task_attachments" ADD COLUMN "filename" varchar(512)`);
        await run('up');
        for (const { table } of TABLES) {
            expect(await columnNames(table)).toContain('filename');
        }
    });

    it.each(TABLES)('down() gives $table back as it was, and up() runs again', async (each) => {
        const before = await columnNames(each.table);
        await run('up');
        await run('down');
        expect(await columnNames(each.table)).toEqual(before);
        expect(await dataSource.query(`SELECT id FROM "${each.table}"`)).toEqual([{ id: 'row-1' }]);
        await expect(
            dataSource.query(`INSERT INTO "${each.table}" VALUES ('row-2', 'owner-1', 'upload-1')`),
        ).rejects.toThrow(/unique/i);
        await run('up');
        expect(await columnNames(each.table)).toEqual([...before, 'filename']);
    });

    it('is a no-op on a database without the tables', async () => {
        for (const { table } of TABLES) await dataSource.query(`DROP TABLE "${table}"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
