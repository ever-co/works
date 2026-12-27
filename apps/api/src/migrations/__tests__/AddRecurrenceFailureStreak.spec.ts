import { DataSource } from 'typeorm';
import { AddRecurrenceFailureStreak1798630000000 } from '../1798630000000-AddRecurrenceFailureStreak';

const COLUMNS = [
    'recurrenceFailureStreak',
    'recurrenceLastError',
    'recurrenceLastFailedFireAt',
    'recurrenceAutoPausedAt',
];

describe('AddRecurrenceFailureStreak1798630000000', () => {
    let dataSource: DataSource;
    const migration = new AddRecurrenceFailureStreak1798630000000();

    const columnNames = async (): Promise<string[]> => {
        const rows: Array<{ name: string }> = await dataSource.query(`PRAGMA table_info("tasks")`);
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
            `CREATE TABLE "tasks" ("id" varchar PRIMARY KEY, "isRecurring" boolean NOT NULL DEFAULT (0), "recurrencePausedAt" datetime)`,
        );
        await dataSource.query(`INSERT INTO "tasks" ("id", "isRecurring") VALUES ('tpl-1', 1)`);
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('goes up, down and up again, and starts every existing schedule at zero', async () => {
        await run('up');
        await run('up');
        expect(await columnNames()).toEqual(expect.arrayContaining(COLUMNS));
        const rows = await dataSource.query(`SELECT id, ${COLUMNS.join(', ')} FROM tasks`);
        expect(rows).toEqual([
            {
                id: 'tpl-1',
                recurrenceFailureStreak: 0,
                recurrenceLastError: null,
                recurrenceLastFailedFireAt: null,
                recurrenceAutoPausedAt: null,
            },
        ]);

        await run('down');
        expect(await columnNames()).toEqual(['id', 'isRecurring', 'recurrencePausedAt']);
        expect(await dataSource.query(`SELECT id FROM tasks`)).toEqual([{ id: 'tpl-1' }]);

        await run('up');
        expect(await columnNames()).toEqual(expect.arrayContaining(COLUMNS));
    });

    it('finishes a half applied run and does nothing without the table', async () => {
        await dataSource.query(`ALTER TABLE "tasks" ADD COLUMN "recurrenceLastError" text`);
        await run('up');
        expect(await columnNames()).toEqual(expect.arrayContaining(COLUMNS));

        await dataSource.query(`DROP TABLE "tasks"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
