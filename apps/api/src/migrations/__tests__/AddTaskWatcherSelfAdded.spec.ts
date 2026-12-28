import { DataSource } from 'typeorm';
import { AddTaskWatcherSelfAdded1798820000000 } from '../1798820000000-AddTaskWatcherSelfAdded';

describe('AddTaskWatcherSelfAdded1798820000000', () => {
    let dataSource: DataSource;
    const migration = new AddTaskWatcherSelfAdded1798820000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const rows = () => dataSource.query(`SELECT * FROM "task_watchers"`);
    const watcher = { id: 'w1', taskId: 't1', userId: 'u1' };

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "task_watchers" ("id" varchar PRIMARY KEY NOT NULL, "taskId" varchar NOT NULL, "userId" varchar NOT NULL)`,
        );
        await dataSource.query(
            `INSERT INTO "task_watchers" VALUES (?, ?, ?)`,
            Object.values(watcher),
        );
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('runs up, down and up again, and twice in a row, and keeps every watcher as added by somebody else', async () => {
        await up();
        await up();
        expect(await rows()).toEqual([{ ...watcher, selfAdded: 0 }]);
        await down();
        await down();
        expect(await rows()).toEqual([watcher]);
        await up();
        expect(await rows()).toEqual([{ ...watcher, selfAdded: 0 }]);
    });

    it('does nothing when the table does not exist yet', async () => {
        await dataSource.query(`DROP TABLE "task_watchers"`);
        await expect(up()).resolves.toBeUndefined();
        await expect(down()).resolves.toBeUndefined();
    });
});
