import { DataSource } from 'typeorm';
import { AddIngestedEventIsHistory1799200000000 } from '../1799200000000-AddIngestedEventIsHistory';

/** On in-memory better-sqlite3 (the physical schema through `PRAGMA`). */
describe('AddIngestedEventIsHistory1799200000000', () => {
    let dataSource: DataSource;
    const migration = new AddIngestedEventIsHistory1799200000000();

    const columnNames = async (): Promise<string[]> => {
        const columns: Array<{ name: string }> = await dataSource.query(
            `PRAGMA table_info("ingested_events")`,
        );
        return columns.map(({ name }) => name);
    };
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
        await dataSource.query(
            `CREATE TABLE "ingested_events" ("id" varchar PRIMARY KEY, "source" varchar NOT NULL)`,
        );
        await dataSource.query(
            `INSERT INTO "ingested_events" ("id", "source") VALUES ('e-1', 'jira-connector')`,
        );
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds the column once: what is there counts as new, and so does a row that says nothing', async () => {
        await run('up');
        await run('up');
        await dataSource.query(
            `INSERT INTO "ingested_events" ("id", "source") VALUES ('e-2', 'jira-connector')`,
        );

        expect(await columnNames()).toEqual(['id', 'source', 'isHistory']);
        const rows = await dataSource.query(`SELECT "id", "isHistory" FROM "ingested_events"`);
        expect(rows).toEqual([
            { id: 'e-1', isHistory: 0 },
            { id: 'e-2', isHistory: 0 },
        ]);
    });

    it('down() drops exactly what up() added, keeps the rows, and up() runs again', async () => {
        await run('up');
        await run('down');
        expect(await columnNames()).toEqual(['id', 'source']);
        expect(await dataSource.query(`SELECT id FROM ingested_events`)).toEqual([{ id: 'e-1' }]);

        await run('up');
        expect(await columnNames()).toHaveLength(3);
    });

    it('is a no-op on a database without the table', async () => {
        await dataSource.query(`DROP TABLE "ingested_events"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
