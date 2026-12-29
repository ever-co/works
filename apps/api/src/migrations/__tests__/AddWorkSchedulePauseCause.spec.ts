import { DataSource } from 'typeorm';
import { AddWorkSchedulePauseCause1799320000000 } from '../1799320000000-AddWorkSchedulePauseCause';

describe('AddWorkSchedulePauseCause1799320000000', () => {
    let dataSource: DataSource;
    const migration = new AddWorkSchedulePauseCause1799320000000();

    const columnNames = async (): Promise<string[]> => {
        const rows: Array<{ name: string }> = await dataSource.query(
            `PRAGMA table_info("work_schedules")`,
        );
        return rows.map((row) => row.name);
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
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:' });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "work_schedules" ("id" varchar PRIMARY KEY, "status" varchar NOT NULL)`,
        );
        await dataSource.query(
            `INSERT INTO "work_schedules" ("id", "status") VALUES ('schedule-1', 'paused')`,
        );
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('goes up, down and up again, and leaves the cause of an older pause open', async () => {
        await run('up');
        await run('up');
        expect(await columnNames()).toEqual(['id', 'status', 'pausedReason', 'pausedAt']);
        expect(await dataSource.query(`SELECT * FROM "work_schedules"`)).toEqual([
            { id: 'schedule-1', status: 'paused', pausedReason: null, pausedAt: null },
        ]);

        await run('down');
        expect(await columnNames()).toEqual(['id', 'status']);
        expect(await dataSource.query(`SELECT id FROM "work_schedules"`)).toEqual([
            { id: 'schedule-1' },
        ]);

        await run('up');
        expect(await columnNames()).toEqual(['id', 'status', 'pausedReason', 'pausedAt']);
    });

    it('finishes a half applied run and does nothing without the table', async () => {
        await dataSource.query(
            `ALTER TABLE "work_schedules" ADD COLUMN "pausedReason" varchar(32)`,
        );
        await run('up');
        expect(await columnNames()).toContain('pausedAt');

        await dataSource.query(`DROP TABLE "work_schedules"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
