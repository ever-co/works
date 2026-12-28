import { DataSource } from 'typeorm';
import { CreateFeedReadState1799240000000 } from '../1799240000000-CreateFeedReadState';

const TABLE = 'feed_read_state';

describe('CreateFeedReadState1799240000000', () => {
    let dataSource: DataSource;
    const migration = new CreateFeedReadState1799240000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const exists = () => dataSource.createQueryRunner().hasTable(TABLE);
    const insert = (id: string, scopeKey: string) =>
        dataSource.query(
            `INSERT INTO "${TABLE}"
                ("id", "userId", "scopeKey", "lastSeenAt", "lastSeenKey", "lastSeenActivityId", "lastVisitedAt")
             VALUES (?, 'u1', ?, '2026-12-28 10:00:00', '2026-12-28T10:00:00', 'a1', '2026-12-28 10:05:00')`,
            [id, scopeKey],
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

    it('creates an empty table with one mark per person and scope, deleted with the person', async () => {
        await up();
        expect(await dataSource.query(`SELECT * FROM "${TABLE}"`)).toEqual([]);

        await insert('m1', 'personal');
        await insert('m2', 'org-1');
        await expect(insert('m3', 'personal')).rejects.toThrow(/UNIQUE/);

        await dataSource.query(`DELETE FROM "users" WHERE "id" = 'u1'`);
        expect(await dataSource.query(`SELECT * FROM "${TABLE}"`)).toEqual([]);
    });

    it('runs up, down and up again, and twice in a row', async () => {
        await up();
        await up();
        expect(await exists()).toBe(true);
        await down();
        await down();
        expect(await exists()).toBe(false);
        await up();
        expect(await exists()).toBe(true);
    });
});
