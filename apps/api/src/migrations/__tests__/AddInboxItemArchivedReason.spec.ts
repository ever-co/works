import { DataSource, Table } from 'typeorm';
import { AddInboxItemArchivedReason1798740000000 } from '../1798740000000-AddInboxItemArchivedReason';

/**
 * Same in-memory better-sqlite3 harness as the sibling inbox migration
 * specs. What matters: existing items survive with NULL (how they were put
 * aside was never recorded), re-running is a no-op, and `down()` reverses it.
 */
describe('AddInboxItemArchivedReason1798740000000', () => {
    let dataSource: DataSource;
    const migration = new AddInboxItemArchivedReason1798740000000();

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
            ['item-1', 'user-1', 'escalation', 'Checks stayed red', 'Retry?', 'escalation', 'open'],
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

    it('adds a nullable archivedReason column and leaves existing items unrecorded', async () => {
        await runUp();
        const runner = dataSource.createQueryRunner();
        const items = await runner.getTable('inbox_items');
        await runner.release();
        expect(items?.findColumnByName('archivedReason')).toMatchObject({ isNullable: true });
        expect(
            await dataSource.query(`SELECT id, "archivedReason" FROM inbox_items WHERE id = ?`, [
                'item-1',
            ]),
        ).toEqual([{ id: 'item-1', archivedReason: null }]);
    });

    it('is idempotent on re-run and reversible', async () => {
        await runUp();
        await runUp();
        const runner = dataSource.createQueryRunner();
        expect(
            (await runner.getTable('inbox_items'))?.findColumnByName('archivedReason'),
        ).toBeDefined();
        await migration.down(runner);
        expect(
            (await runner.getTable('inbox_items'))?.findColumnByName('archivedReason'),
        ).toBeUndefined();
        await migration.down(runner);
        expect(
            (await runner.getTable('inbox_items'))?.findColumnByName('archivedReason'),
        ).toBeUndefined();
        await runner.release();
    });
});
