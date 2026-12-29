import { DataSource, Table } from 'typeorm';
import { AddInboxItemAnswerUndo1799250000000 } from '../1799250000000-AddInboxItemAnswerUndo';

/**
 * Same in-memory better-sqlite3 harness as the sibling inbox migration
 * specs. What matters: an item answered before survives with NULL (what its
 * answer did was never recorded, so it is not undone), re-running is a no-op,
 * and `down()` reverses it.
 */
describe('AddInboxItemAnswerUndo1799250000000', () => {
    let dataSource: DataSource;
    const migration = new AddInboxItemAnswerUndo1799250000000();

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
                name: 'inbox_items',
                columns: [
                    { name: 'id', type: 'uuid', isPrimary: true },
                    { name: 'userId', type: 'uuid' },
                    { name: 'kind', type: 'varchar', length: '16' },
                    { name: 'title', type: 'varchar', length: '300' },
                    { name: 'body', type: 'text' },
                    { name: 'sourceType', type: 'varchar', length: '24' },
                    { name: 'status', type: 'varchar', length: '16', default: "'open'" },
                    { name: 'answeredAt', type: 'timestamp', isNullable: true },
                ],
            }),
        );
        await runner.query(
            `INSERT INTO inbox_items (id, "userId", kind, title, body, "sourceType", status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                'item-1',
                'user-1',
                'escalation',
                'Checks stayed red',
                'Retry?',
                'escalation',
                'answered',
            ],
        );
        await runner.release();
    });

    afterEach(async () => {
        if (dataSource.isInitialized) await dataSource.destroy();
    });

    async function runUp(): Promise<void> {
        const runner = dataSource.createQueryRunner();
        await migration.up(runner);
        await runner.release();
    }

    async function columnNames(): Promise<string[]> {
        const runner = dataSource.createQueryRunner();
        const items = await runner.getTable('inbox_items');
        await runner.release();
        return (items?.columns ?? []).map((column) => column.name);
    }

    it('adds both columns and leaves an item answered before without them', async () => {
        await runUp();
        const rows = await dataSource.query(
            `SELECT id, status, "answerEffect", "withdrawnAnswers" FROM inbox_items`,
        );
        expect(rows).toEqual([
            { id: 'item-1', status: 'answered', answerEffect: null, withdrawnAnswers: null },
        ]);
    });

    it('is idempotent on re-run and reversible', async () => {
        await runUp();
        await runUp();
        expect(await columnNames()).toEqual(
            expect.arrayContaining(['answerEffect', 'withdrawnAnswers']),
        );
        const runner = dataSource.createQueryRunner();
        await migration.down(runner);
        await migration.down(runner);
        await runner.release();
        const left = await columnNames();
        expect(left).not.toContain('answerEffect');
        expect(left).not.toContain('withdrawnAnswers');
    });
});
