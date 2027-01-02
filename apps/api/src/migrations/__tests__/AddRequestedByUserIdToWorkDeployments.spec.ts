import { DataSource } from 'typeorm';
import { AddRequestedByUserIdToWorkDeployments1798960000000 } from '../1798960000000-AddRequestedByUserIdToWorkDeployments';

describe('AddRequestedByUserIdToWorkDeployments1798960000000', () => {
    let dataSource: DataSource;
    const migration = new AddRequestedByUserIdToWorkDeployments1798960000000();

    type ColumnInfo = { name: string; notnull: number; dflt_value: string | null };
    const columns = async (): Promise<ColumnInfo[]> =>
        (await dataSource.query(`PRAGMA table_info("work_deployments")`)) as ColumnInfo[];
    const run = async (direction: 'up' | 'down') => {
        const runner = dataSource.createQueryRunner();
        await migration[direction](runner);
        await runner.release();
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [],
            synchronize: false,
        });
        await dataSource.initialize();
        await dataSource.query(`
            CREATE TABLE "work_deployments" (
                "id" varchar PRIMARY KEY NOT NULL,
                "workId" varchar NOT NULL,
                "triggeredByUserId" varchar
            )
        `);
        await dataSource.query(
            `INSERT INTO "work_deployments" ("id", "workId", "triggeredByUserId") VALUES ('d1', 'w1', 'owner-1')`,
        );
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds a nullable column and guesses nobody for the rows that are there', async () => {
        const before = await columns();

        await run('up');

        const after = await columns();
        const column = after.find((candidate) => candidate.name === 'requestedByUserId');
        expect(column?.notnull).toBe(0);
        expect(column?.dflt_value).toBeNull();
        expect(after.filter((candidate) => candidate !== column)).toEqual(before);
        expect(
            await dataSource.query(
                `SELECT "requestedByUserId", "triggeredByUserId" FROM "work_deployments"`,
            ),
        ).toEqual([{ requestedByUserId: null, triggeredByUserId: 'owner-1' }]);
    });

    it('runs up, down and up again', async () => {
        const before = await columns();

        await run('up');
        await expect(run('up')).resolves.toBeUndefined();
        await run('down');
        expect(await columns()).toEqual(before);

        await run('up');
        expect((await columns()).map(({ name }) => name)).toContain('requestedByUserId');
    });

    it('does nothing on a database without the table yet', async () => {
        await dataSource.query(`DROP TABLE "work_deployments"`);

        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
