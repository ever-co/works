import { DataSource } from 'typeorm';
import { AddTaskBranchCleanupCheckedAt1798550000000 } from '../1798550000000-AddTaskBranchCleanupCheckedAt';

describe('AddTaskBranchCleanupCheckedAt1798550000000', () => {
    let dataSource: DataSource;
    const migration = new AddTaskBranchCleanupCheckedAt1798550000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const rows = () => dataSource.query(`SELECT * FROM "tasks" ORDER BY "id"`);
    const task = { id: 't1', title: 'Add prices', branchRef: 'task/t-1-add-prices' };
    const migrated = { ...task, branchCleanupCheckedAt: null, branchCleanupFailedAt: null };

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "tasks" ("id" varchar PRIMARY KEY NOT NULL, "title" varchar(200), "branchRef" varchar(200))`,
        );
        await dataSource.query(`INSERT INTO "tasks" VALUES (?, ?, ?)`, Object.values(task));
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('runs up, down and up again, and twice in a row, keeping the rows', async () => {
        await up();
        await up();
        expect(await rows()).toEqual([migrated]);
        await down();
        await down();
        expect(await rows()).toEqual([task]);
        await up();
        expect(await rows()).toEqual([migrated]);
    });

    it('keeps every row that points at a Task when the runner reverts it inside a transaction', async () => {
        await dataSource.query(
            `CREATE TABLE "messages" ("id" varchar PRIMARY KEY NOT NULL, "taskId" varchar NOT NULL REFERENCES "tasks" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.query(`INSERT INTO "messages" VALUES ('m1', 't1')`);
        const asTheRunnerDoes = async (step: 'up' | 'down') => {
            const queryRunner = dataSource.createQueryRunner();
            await queryRunner.startTransaction();
            await queryRunner.beforeMigration();
            await migration[step](queryRunner);
            await queryRunner.afterMigration();
            await queryRunner.commitTransaction();
            await queryRunner.release();
        };

        await asTheRunnerDoes('up');
        await asTheRunnerDoes('down');
        await asTheRunnerDoes('up');

        expect(await dataSource.query(`SELECT * FROM "messages"`)).toEqual([
            { id: 'm1', taskId: 't1' },
        ]);
    });

    it('does nothing when the table does not exist yet', async () => {
        await dataSource.query(`DROP TABLE "tasks"`);
        await expect(up()).resolves.toBeUndefined();
        await expect(down()).resolves.toBeUndefined();
    });
});
