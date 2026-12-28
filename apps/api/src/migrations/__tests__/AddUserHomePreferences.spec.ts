import { DataSource } from 'typeorm';
import { AddUserHomePreferences1799300000000 } from '../1799300000000-AddUserHomePreferences';

const TABLE = 'user_home_preferences';

describe('AddUserHomePreferences1799300000000', () => {
    let dataSource: DataSource;
    const migration = new AddUserHomePreferences1799300000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const exists = () => dataSource.createQueryRunner().hasTable(TABLE);
    const rows = () => dataSource.query(`SELECT "userId", "hiddenBlocks" FROM "${TABLE}"`);
    const insert = (userId: string) =>
        dataSource.query(
            `INSERT INTO "${TABLE}" ("userId", "hiddenBlocks") VALUES (?, '["today"]')`,
            [userId],
        );

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = ON');
        await dataSource.query(`CREATE TABLE "users" ("id" varchar PRIMARY KEY NOT NULL)`);
        await dataSource.query(`INSERT INTO "users" ("id") VALUES ('u1')`);
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('creates an empty table with one row per person, deleted with the person', async () => {
        await up();
        expect(await rows()).toEqual([]);

        await insert('u1');
        await expect(insert('u1')).rejects.toThrow(/UNIQUE/);
        await expect(insert('nobody')).rejects.toThrow(/FOREIGN KEY/);
        expect(await rows()).toEqual([{ userId: 'u1', hiddenBlocks: '["today"]' }]);

        await dataSource.query(`DELETE FROM "users" WHERE "id" = 'u1'`);
        expect(await rows()).toEqual([]);
    });

    it('runs up, down and up again, and twice in a row', async () => {
        await up();
        await insert('u1');
        await up();
        expect(await rows()).toHaveLength(1);
        await down();
        await down();
        expect(await exists()).toBe(false);
        await up();
        expect(await exists()).toBe(true);
    });
});
