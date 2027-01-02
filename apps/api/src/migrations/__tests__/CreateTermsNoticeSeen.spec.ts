import { DataSource } from 'typeorm';
import { CreateTermsNoticeSeen1799440000000 } from '../1799440000000-CreateTermsNoticeSeen';

const TABLE = 'terms_notice_seen';

describe('CreateTermsNoticeSeen1799440000000', () => {
    let dataSource: DataSource;
    const migration = new CreateTermsNoticeSeen1799440000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const exists = () => dataSource.createQueryRunner().hasTable(TABLE);
    const rows = () => dataSource.query(`SELECT "userId", "version" FROM "${TABLE}"`);
    const insert = (userId: string, version: string) =>
        dataSource.query(
            `INSERT INTO "${TABLE}" ("userId", "documentId", "version", "firstSeenAt")
             VALUES (?, 'tos:ever-works', ?, '2027-01-01 10:00:00.000')`,
            [userId, version],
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

    it('creates an empty table with one date per person and version, deleted with the person', async () => {
        await up();
        expect(await rows()).toEqual([]);

        await insert('u1', '1.2.0');
        await insert('u1', '1.3.0');
        await expect(insert('u1', '1.2.0')).rejects.toThrow(/UNIQUE/);
        await expect(insert('nobody', '1.2.0')).rejects.toThrow(/FOREIGN KEY/);
        expect(await rows()).toHaveLength(2);

        await dataSource.query(`DELETE FROM "users" WHERE "id" = 'u1'`);
        expect(await rows()).toEqual([]);
    });

    it('runs up, down and up again, and twice in a row', async () => {
        await up();
        await insert('u1', '1.2.0');
        await up();
        expect(await rows()).toHaveLength(1);
        await down();
        await down();
        expect(await exists()).toBe(false);
        await up();
        expect(await exists()).toBe(true);
    });
});
