import { DataSource } from 'typeorm';
import { AddUserLocale1798530000000 } from '../1798530000000-AddUserLocale';

describe('AddUserLocale1798530000000', () => {
    let dataSource: DataSource;
    const migration = new AddUserLocale1798530000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const rows = () => dataSource.query(`SELECT * FROM "users" ORDER BY "id"`);

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "users" ("id" varchar PRIMARY KEY NOT NULL, "email" varchar(255), "displayName" varchar(100))`,
        );
        await dataSource.query(
            `INSERT INTO "users" ("id", "email", "displayName") VALUES ('u1', 'mara.lind@example.com', 'Mara Lind')`,
        );
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('leaves every existing person without a language and stores one for a new person', async () => {
        await up();
        await dataSource.query(
            `INSERT INTO "users" ("id", "email", "displayName", "locale") VALUES ('u2', 'jon.ek@example.com', NULL, 'de')`,
        );

        expect(await rows()).toEqual([
            { id: 'u1', email: 'mara.lind@example.com', displayName: 'Mara Lind', locale: null },
            { id: 'u2', email: 'jon.ek@example.com', displayName: null, locale: 'de' },
        ]);
    });

    it('runs up, down and up again, and twice in a row, keeping the rows', async () => {
        await up();
        await up();
        await down();
        await down();
        expect(await rows()).toEqual([
            { id: 'u1', email: 'mara.lind@example.com', displayName: 'Mara Lind' },
        ]);
        await up();
        expect(await rows()).toEqual([
            { id: 'u1', email: 'mara.lind@example.com', displayName: 'Mara Lind', locale: null },
        ]);
    });

    it('keeps every row that points at a person when the runner reverts it inside a transaction', async () => {
        await dataSource.query(
            `CREATE TABLE "sessions" ("id" varchar PRIMARY KEY NOT NULL, "userId" varchar NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.query(`INSERT INTO "sessions" ("id", "userId") VALUES ('s1', 'u1')`);
        // As TypeORM's `migration:revert` does it: the transaction first, so the
        // runner's `PRAGMA foreign_keys = OFF` comes too late to have any effect.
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

        expect(await dataSource.query(`SELECT * FROM "sessions"`)).toEqual([
            { id: 's1', userId: 'u1' },
        ]);
    });

    it('does nothing when the table does not exist yet', async () => {
        await dataSource.query(`DROP TABLE "users"`);
        await expect(up()).resolves.toBeUndefined();
        await expect(down()).resolves.toBeUndefined();
    });
});
