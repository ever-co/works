import { DataSource, MigrationInterface, QueryRunner } from 'typeorm';
import { AddWorkWebsiteTemplateAutoRedeploy1798420000000 } from '../migrations/1798420000000-AddWorkWebsiteTemplateAutoRedeploy';
import { MigrationDataSource } from './migration-data-source';

class CreateParents1700000000000 implements MigrationInterface {
    name = 'CreateParents1700000000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "parents" ("id" varchar PRIMARY KEY NOT NULL)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "parents"`);
    }
}

// Like a down that removes the rows its up seeded while older tables still point at them.
class DeleteSeededParent1700000001000 implements MigrationInterface {
    name = 'DeleteSeededParent1700000001000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`INSERT INTO "parents" ("id") VALUES ('seeded')`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM "parents" WHERE "id" = 'seeded'`);
    }
}

function sqliteSource(migrations: Array<new () => MigrationInterface>): MigrationDataSource {
    return new MigrationDataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        migrations,
        migrationsTableName: 'migrations',
        migrationsTransactionMode: 'all',
    });
}

async function foreignKeysAreOn(dataSource: DataSource): Promise<boolean> {
    const [row] = await dataSource.query('PRAGMA foreign_keys');
    return row.foreign_keys === 1;
}

async function recordedMigrations(dataSource: DataSource): Promise<string[]> {
    const rows: Array<{ name: string }> = await dataSource.query(`SELECT "name" FROM "migrations"`);
    return rows.map((row) => row.name);
}

describe('MigrationDataSource on SQLite', () => {
    let dataSource: MigrationDataSource;

    afterEach(async () => {
        if (dataSource?.isInitialized) {
            await dataSource.destroy();
        }
    });

    it('reverts a column of works and keeps every row that points at a Work', async () => {
        dataSource = sqliteSource([AddWorkWebsiteTemplateAutoRedeploy1798420000000]);
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "works" ("id" varchar PRIMARY KEY NOT NULL, "name" varchar NOT NULL)`,
        );
        await dataSource.query(
            `CREATE TABLE "work_deployments" ("id" varchar PRIMARY KEY NOT NULL, "workId" varchar NOT NULL REFERENCES "works" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.query(
            `CREATE TABLE "activity_log" ("id" varchar PRIMARY KEY NOT NULL, "workId" varchar REFERENCES "works" ("id") ON DELETE SET NULL)`,
        );
        await dataSource.query(`INSERT INTO "works" ("id", "name") VALUES ('w1', 'Harbor Notes')`);
        await dataSource.query(
            `INSERT INTO "work_deployments" ("id", "workId") VALUES ('d1', 'w1')`,
        );
        await dataSource.query(`INSERT INTO "activity_log" ("id", "workId") VALUES ('a1', 'w1')`);
        await dataSource.runMigrations();

        await dataSource.undoLastMigration();

        const works = await dataSource.query(`SELECT * FROM "works"`);
        expect(works).toEqual([{ id: 'w1', name: 'Harbor Notes' }]);
        expect(await dataSource.query(`SELECT * FROM "work_deployments"`)).toEqual([
            { id: 'd1', workId: 'w1' },
        ]);
        expect(await dataSource.query(`SELECT * FROM "activity_log"`)).toEqual([
            { id: 'a1', workId: 'w1' },
        ]);
        expect(await recordedMigrations(dataSource)).toEqual([]);
        expect(await foreignKeysAreOn(dataSource)).toBe(true);
    });

    it('changes nothing when the revert would leave rows pointing at nothing', async () => {
        dataSource = sqliteSource([CreateParents1700000000000]);
        await dataSource.initialize();
        await dataSource.runMigrations();
        await dataSource.query(
            `CREATE TABLE "children" ("id" varchar PRIMARY KEY NOT NULL, "parentId" varchar NOT NULL REFERENCES "parents" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.query(`INSERT INTO "parents" ("id") VALUES ('p1')`);
        await dataSource.query(`INSERT INTO "children" ("id", "parentId") VALUES ('c1', 'p1')`);

        await expect(dataSource.undoLastMigration()).rejects.toThrow(
            '1 row(s) in children pointing at rows that no longer exist, so nothing was changed',
        );

        expect(await dataSource.query(`SELECT * FROM "parents"`)).toEqual([{ id: 'p1' }]);
        expect(await dataSource.query(`SELECT * FROM "children"`)).toEqual([
            { id: 'c1', parentId: 'p1' },
        ]);
        expect(await recordedMigrations(dataSource)).toEqual(['CreateParents1700000000000']);
        expect(await foreignKeysAreOn(dataSource)).toBe(true);
    });

    it('refuses a down that deletes rows older tables still point at, and says how to go on', async () => {
        dataSource = sqliteSource([DeleteSeededParent1700000001000]);
        await dataSource.initialize();
        await dataSource.query(`CREATE TABLE "parents" ("id" varchar PRIMARY KEY NOT NULL)`);
        await dataSource.query(
            `CREATE TABLE "children" ("id" varchar PRIMARY KEY NOT NULL, "parentId" varchar NOT NULL REFERENCES "parents" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.runMigrations();
        await dataSource.query(`INSERT INTO "children" ("id", "parentId") VALUES ('c1', 'seeded')`);

        await expect(dataSource.undoLastMigration()).rejects.toThrow(
            'so nothing was changed. Remove or re-link those rows, or revert the migrations that created those tables if they are newer, then try again.',
        );

        expect(await dataSource.query(`SELECT * FROM "parents"`)).toEqual([{ id: 'seeded' }]);
        expect(await dataSource.query(`SELECT * FROM "children"`)).toEqual([
            { id: 'c1', parentId: 'seeded' },
        ]);
        expect(await recordedMigrations(dataSource)).toEqual(['DeleteSeededParent1700000001000']);
    });

    it('reverts even when the database already had rows pointing at nothing', async () => {
        dataSource = sqliteSource([AddWorkWebsiteTemplateAutoRedeploy1798420000000]);
        await dataSource.initialize();
        await dataSource.query(`CREATE TABLE "works" ("id" varchar PRIMARY KEY NOT NULL)`);
        await dataSource.query(
            `CREATE TABLE "work_deployments" ("id" varchar PRIMARY KEY NOT NULL, "workId" varchar NOT NULL REFERENCES "works" ("id") ON DELETE CASCADE)`,
        );
        await dataSource.query('PRAGMA foreign_keys = OFF');
        await dataSource.query(
            `INSERT INTO "work_deployments" ("id", "workId") VALUES ('d0', 'removed-long-ago')`,
        );
        await dataSource.query('PRAGMA foreign_keys = ON');
        await dataSource.runMigrations();

        await dataSource.undoLastMigration();

        expect(await dataSource.query(`SELECT * FROM "work_deployments"`)).toEqual([
            { id: 'd0', workId: 'removed-long-ago' },
        ]);
        expect(await recordedMigrations(dataSource)).toEqual([]);
    });

    it('only removes the record of a fake revert', async () => {
        dataSource = sqliteSource([CreateParents1700000000000]);
        await dataSource.initialize();
        await dataSource.runMigrations();

        await dataSource.undoLastMigration({ fake: true });

        expect(await dataSource.query(`SELECT * FROM "parents"`)).toEqual([]);
        expect(await recordedMigrations(dataSource)).toEqual([]);
    });
});

describe('MigrationDataSource elsewhere', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('leaves a revert without a transaction to TypeORM, which switches the keys off itself there', async () => {
        const typeormRevert = jest
            .spyOn(DataSource.prototype, 'undoLastMigration')
            .mockResolvedValue();
        const dataSource = sqliteSource([]);

        await dataSource.undoLastMigration({ transaction: 'none' });

        expect(typeormRevert).toHaveBeenCalledWith({ transaction: 'none' });
    });

    it('reverts PostgreSQL exactly as TypeORM does', async () => {
        const typeormRevert = jest
            .spyOn(DataSource.prototype, 'undoLastMigration')
            .mockResolvedValue();
        const dataSource = new MigrationDataSource({ type: 'postgres', migrations: [] });

        await dataSource.undoLastMigration({ transaction: 'all' });

        expect(typeormRevert).toHaveBeenCalledWith({ transaction: 'all' });
    });
});
