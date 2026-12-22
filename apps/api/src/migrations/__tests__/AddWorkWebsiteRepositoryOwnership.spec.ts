import { DataSource } from 'typeorm';
import { AddWorkWebsiteRepositoryOwnership1798350000000 } from '../1798350000000-AddWorkWebsiteRepositoryOwnership';

/**
 * The website repository a Work made for itself — the nullable `works.websiteRepositoryFullName`
 * and `works.websiteRepositoryId` columns, on in-memory better-sqlite3 (the PHYSICAL schema
 * through `PRAGMA`): added, idempotent, every existing row reads as "no record of creating it"
 * (so the Work delete keeps its website repository), dropped by `down`, and a no-op without the
 * table.
 */
describe('AddWorkWebsiteRepositoryOwnership1798350000000', () => {
    let dataSource: DataSource;
    const migration = new AddWorkWebsiteRepositoryOwnership1798350000000();

    const columns = async (): Promise<Array<{ name: string; type: string; notnull: number }>> =>
        (await dataSource.query(`PRAGMA table_info("works")`)) as Array<{
            name: string;
            type: string;
            notnull: number;
        }>;
    const run = async (direction: 'up' | 'down') => {
        const runner = dataSource.createQueryRunner();
        try {
            await migration[direction](runner);
        } finally {
            await runner.release();
        }
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [],
            synchronize: false,
        });
        await dataSource.initialize();
        await dataSource.query(
            `CREATE TABLE "works" ("id" varchar PRIMARY KEY, "slug" varchar NOT NULL, "owner" varchar)`,
        );
        await dataSource.query(
            `INSERT INTO "works" ("id", "slug", "owner") VALUES ('w-1', 'tools', 'ever-works-cloud'), ('w-2', 'tools', 'ever-works-cloud')`,
        );
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds both nullable columns, idempotently, without touching rows', async () => {
        await run('up');
        await run('up');
        const added = (await columns()).filter((column) =>
            ['websiteRepositoryFullName', 'websiteRepositoryId'].includes(column.name),
        );
        expect(added).toEqual([
            expect.objectContaining({
                name: 'websiteRepositoryFullName',
                notnull: 0,
                type: 'varchar(255)',
            }),
            expect.objectContaining({
                name: 'websiteRepositoryId',
                notnull: 0,
                type: 'varchar(32)',
            }),
        ]);
        // No backfill: nothing proves which Work made an existing website repository.
        expect(
            await dataSource.query(
                `SELECT id, websiteRepositoryFullName, websiteRepositoryId FROM works ORDER BY id`,
            ),
        ).toEqual([
            { id: 'w-1', websiteRepositoryFullName: null, websiteRepositoryId: null },
            { id: 'w-2', websiteRepositoryFullName: null, websiteRepositoryId: null },
        ]);
    });

    it('converges a partially applied database (one column already there)', async () => {
        await dataSource.query(`ALTER TABLE "works" ADD COLUMN "websiteRepositoryId" varchar(32)`);
        await run('up');
        const names = (await columns()).map((column) => column.name);
        expect(names.filter((name) => name === 'websiteRepositoryId')).toHaveLength(1);
        expect(names).toContain('websiteRepositoryFullName');
    });

    it('keeps a record written after it', async () => {
        await run('up');
        await dataSource.query(
            `UPDATE works SET websiteRepositoryFullName = 'ever-works-cloud/tools-website', websiteRepositoryId = '123456789' WHERE id = 'w-1'`,
        );
        expect(
            await dataSource.query(
                `SELECT id, websiteRepositoryFullName, websiteRepositoryId FROM works ORDER BY id`,
            ),
        ).toEqual([
            {
                id: 'w-1',
                websiteRepositoryFullName: 'ever-works-cloud/tools-website',
                websiteRepositoryId: '123456789',
            },
            { id: 'w-2', websiteRepositoryFullName: null, websiteRepositoryId: null },
        ]);
    });

    it('down() drops exactly what up() added and keeps the rows', async () => {
        await run('up');
        await run('down');
        const names = (await columns()).map((column) => column.name);
        expect(names).toEqual(['id', 'slug', 'owner']);
        expect(await dataSource.query(`SELECT id FROM works ORDER BY id`)).toEqual([
            { id: 'w-1' },
            { id: 'w-2' },
        ]);
    });

    it('is a no-op on a database without the works table', async () => {
        await dataSource.query(`DROP TABLE "works"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
