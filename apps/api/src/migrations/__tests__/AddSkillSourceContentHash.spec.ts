import { DataSource } from 'typeorm';
import { AddSkillSourceContentHash1798950000000 } from '../1798950000000-AddSkillSourceContentHash';

/** On in-memory better-sqlite3 (the physical schema through `PRAGMA`). */
describe('AddSkillSourceContentHash1798950000000', () => {
    let dataSource: DataSource;
    const migration = new AddSkillSourceContentHash1798950000000();

    const columnNames = async (): Promise<string[]> => {
        const columns: Array<{ name: string }> = await dataSource.query(
            `PRAGMA table_info("skills")`,
        );
        return columns.map((column) => column.name);
    };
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
            `CREATE TABLE "skills" ("id" varchar PRIMARY KEY, "contentHash" varchar(64) NOT NULL)`,
        );
        await dataSource.query(`INSERT INTO "skills" ("id", "contentHash") VALUES ('s-1', 'abc')`);
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    it('adds the column once, and an existing Skill has no record', async () => {
        await run('up');
        await run('up');

        expect(await columnNames()).toEqual(['id', 'contentHash', 'sourceContentHash']);
        expect(await dataSource.query(`SELECT * FROM "skills"`)).toEqual([
            { id: 's-1', contentHash: 'abc', sourceContentHash: null },
        ]);
    });

    it('down() drops what up() added, keeps the rows, and up() runs again', async () => {
        await run('up');
        await run('down');
        expect(await columnNames()).toEqual(['id', 'contentHash']);
        expect(await dataSource.query(`SELECT "id" FROM "skills"`)).toEqual([{ id: 's-1' }]);

        await run('up');
        expect(await columnNames()).toContain('sourceContentHash');
    });
});
