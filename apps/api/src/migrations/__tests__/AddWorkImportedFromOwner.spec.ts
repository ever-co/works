import { DataSource } from 'typeorm';
import { AddWorkImportedFromOwner1798590000000 } from '../1798590000000-AddWorkImportedFromOwner';

/**
 * The owner an import made a Work from, on in-memory better-sqlite3 (the physical schema through
 * `PRAGMA`).
 */
describe('AddWorkImportedFromOwner1798590000000', () => {
    let dataSource: DataSource;
    const migration = new AddWorkImportedFromOwner1798590000000();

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
            `CREATE TABLE "works" ("id" varchar PRIMARY KEY, "slug" varchar NOT NULL)`,
        );
        await dataSource.query(`INSERT INTO "works" ("id", "slug") VALUES ('w-1', 'recipes')`);
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds the nullable column once, and existing rows have no record', async () => {
        await run('up');
        await run('up');

        expect((await columns()).slice(2)).toEqual([
            expect.objectContaining({
                name: 'importedFromOwner',
                type: 'varchar(255)',
                notnull: 0,
            }),
        ]);
        expect(await dataSource.query(`SELECT "importedFromOwner" FROM works`)).toEqual([
            { importedFromOwner: null },
        ]);
    });

    it('down() drops exactly what up() added, keeps the rows, and up() runs again', async () => {
        await run('up');
        await run('down');
        expect((await columns()).map((column) => column.name)).toEqual(['id', 'slug']);
        expect(await dataSource.query(`SELECT id FROM works`)).toEqual([{ id: 'w-1' }]);

        await run('up');
        expect(await columns()).toHaveLength(3);
    });

    it('is a no-op on a database without the works table', async () => {
        await dataSource.query(`DROP TABLE "works"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
