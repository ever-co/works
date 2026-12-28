import { DataSource, Table } from 'typeorm';
import { AddAgentTemplateSlug1799400000000 } from '../1799400000000-AddAgentTemplateSlug';

/** Runs on a real table: SQLite rebuilds it to add a column, the step that could lose a row. */
describe('AddAgentTemplateSlug1799400000000', () => {
    let dataSource: DataSource;
    const migration = new AddAgentTemplateSlug1799400000000();

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [],
            synchronize: false,
        });
        await dataSource.initialize();
        const runner = dataSource.createQueryRunner();
        await runner.createTable(
            new Table({
                name: 'agents',
                columns: [
                    { name: 'id', type: 'uuid', isPrimary: true },
                    { name: 'name', type: 'varchar' },
                ],
            }),
        );
        await runner.query(`INSERT INTO agents (id, name) VALUES ('agent-1', 'Planner')`);
        await runner.release();
    });

    afterEach(async () => {
        if (dataSource.isInitialized) await dataSource.destroy();
    });

    it('adds the column empty, may run twice, and goes down and up again', async () => {
        const runner = dataSource.createQueryRunner();
        const readAll = () => dataSource.query(`SELECT * FROM agents`);
        const before = { id: 'agent-1', name: 'Planner' };

        await migration.up(runner);
        await migration.up(runner);
        expect(await readAll()).toEqual([{ ...before, templateSlug: null }]);

        await migration.down(runner);
        await migration.down(runner);
        expect(await readAll()).toEqual([before]);

        await migration.up(runner);
        await runner.release();
        expect(await readAll()).toEqual([{ ...before, templateSlug: null }]);
    });
});
