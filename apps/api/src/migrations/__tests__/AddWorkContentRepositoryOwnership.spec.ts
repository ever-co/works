import { DataSource } from 'typeorm';
import { AddWorkContentRepositoryOwnership1798540000000 } from '../1798540000000-AddWorkContentRepositoryOwnership';

const ADDED = [
    { name: 'dataRepositoryFullName', type: 'varchar(255)' },
    { name: 'dataRepositoryId', type: 'varchar(32)' },
    { name: 'mainRepositoryFullName', type: 'varchar(255)' },
    { name: 'mainRepositoryId', type: 'varchar(32)' },
];

/**
 * The record of the data and the main repository a Work made for itself, on in-memory
 * better-sqlite3 (the physical schema through `PRAGMA`).
 */
describe('AddWorkContentRepositoryOwnership1798540000000', () => {
    let dataSource: DataSource;
    const migration = new AddWorkContentRepositoryOwnership1798540000000();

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
        await dataSource.query(`INSERT INTO "works" ("id", "slug") VALUES ('w-1', 'bakery')`);
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds the four nullable columns once, and existing rows have no record', async () => {
        await run('up');
        await run('up');
        const added = (await columns()).slice(2);
        expect(added).toEqual(
            ADDED.map((column) => expect.objectContaining({ ...column, notnull: 0 })),
        );
        const names = ADDED.map(({ name }) => name).join(', ');
        expect(await dataSource.query(`SELECT ${names} FROM works`)).toEqual([
            Object.fromEntries(ADDED.map(({ name }) => [name, null])),
        ]);
    });

    it('converges a partially applied database', async () => {
        await dataSource.query(`ALTER TABLE "works" ADD COLUMN "dataRepositoryId" varchar(32)`);
        await run('up');
        const names = (await columns()).map((column) => column.name);
        expect(names).toHaveLength(2 + ADDED.length);
        expect(names).toEqual(expect.arrayContaining(ADDED.map(({ name }) => name)));
    });

    it('down() drops exactly what up() added, keeps the rows, and up() runs again', async () => {
        await run('up');
        await run('down');
        expect((await columns()).map((column) => column.name)).toEqual(['id', 'slug']);
        expect(await dataSource.query(`SELECT id FROM works`)).toEqual([{ id: 'w-1' }]);
        await run('up');
        expect(await columns()).toHaveLength(2 + ADDED.length);
    });

    it('is a no-op on a database without the works table', async () => {
        await dataSource.query(`DROP TABLE "works"`);
        await expect(run('up')).resolves.toBeUndefined();
        await expect(run('down')).resolves.toBeUndefined();
    });
});
