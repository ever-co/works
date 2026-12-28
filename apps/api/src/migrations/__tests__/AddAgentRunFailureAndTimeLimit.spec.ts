import { DataSource, Table } from 'typeorm';
import { AddAgentRunFailureAndTimeLimit1799290000000 } from '../1799290000000-AddAgentRunFailureAndTimeLimit';

/** Runs on the real schema: SQLite rebuilds a table to add a column, the step that could lose a row. */
describe('AddAgentRunFailureAndTimeLimit1799290000000', () => {
    let dataSource: DataSource;
    const migration = new AddAgentRunFailureAndTimeLimit1799290000000();

    const columnsOf = async (table: string): Promise<Array<{ name: string; notnull: number }>> =>
        dataSource.query(`PRAGMA table_info("${table}")`);

    const namesOf = async (table: string): Promise<string[]> =>
        (await columnsOf(table)).map((column) => column.name);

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
                name: 'agent_runs',
                columns: [
                    { name: 'id', type: 'uuid', isPrimary: true },
                    { name: 'status', type: 'varchar', length: '16' },
                ],
            }),
        );
        await runner.createTable(
            new Table({
                name: 'agents',
                columns: [
                    { name: 'id', type: 'uuid', isPrimary: true },
                    { name: 'name', type: 'varchar' },
                ],
            }),
        );
        await runner.query(`INSERT INTO agent_runs (id, status) VALUES ('run-1', 'failed')`);
        await runner.query(`INSERT INTO agents (id, name) VALUES ('agent-1', 'Research')`);
        await runner.release();
    });

    afterEach(async () => {
        if (dataSource.isInitialized) await dataSource.destroy();
    });

    it('adds the three nullable columns, keeps every row, and may run twice', async () => {
        const runner = dataSource.createQueryRunner();
        await migration.up(runner);
        await migration.up(runner);
        await runner.release();

        const added = [...(await columnsOf('agent_runs')), ...(await columnsOf('agents'))].filter(
            (column) => !['id', 'status', 'name'].includes(column.name),
        );
        expect(added).toEqual([
            expect.objectContaining({ name: 'failureCode', notnull: 0 }),
            expect.objectContaining({ name: 'effectiveTimeoutSeconds', notnull: 0 }),
            expect.objectContaining({ name: 'maxRunDurationSeconds', notnull: 0 }),
        ]);
        expect(await dataSource.query(`SELECT * FROM agent_runs`)).toEqual([
            { id: 'run-1', status: 'failed', failureCode: null, effectiveTimeoutSeconds: null },
        ]);
        expect(await dataSource.query(`SELECT * FROM agents`)).toEqual([
            { id: 'agent-1', name: 'Research', maxRunDurationSeconds: null },
        ]);
    });

    it('goes down to the old tables with their rows, and up again', async () => {
        const runner = dataSource.createQueryRunner();
        await migration.up(runner);
        await migration.down(runner);
        await migration.down(runner);
        expect(await namesOf('agent_runs')).toEqual(['id', 'status']);
        expect(await namesOf('agents')).toEqual(['id', 'name']);
        expect(await dataSource.query(`SELECT id FROM agent_runs`)).toEqual([{ id: 'run-1' }]);

        await migration.up(runner);
        await runner.release();
        expect(await namesOf('agents')).toEqual(['id', 'name', 'maxRunDurationSeconds']);
    });
});
