import { DataSource } from 'typeorm';
import { CreateEverSiChatResults1798510000000 } from '../1798510000000-CreateEverSiChatResults';

const TABLE = 'ever_si_chat_results';

describe('CreateEverSiChatResults1798510000000', () => {
    let dataSource: DataSource;
    const migration = new CreateEverSiChatResults1798510000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const exists = () => dataSource.createQueryRunner().hasTable(TABLE);

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query(
            'CREATE TABLE "conversation_messages" ("id" varchar PRIMARY KEY NOT NULL)',
        );
        await dataSource.query(`INSERT INTO "conversation_messages" ("id") VALUES ('m1')`);
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('runs up, down and up again while the table is unused', async () => {
        await up();
        expect(await exists()).toBe(true);
        await down();
        await down();
        expect(await exists()).toBe(false);
        await up();
        expect(await exists()).toBe(true);
        expect(await dataSource.query('SELECT "id" FROM "conversation_messages"')).toEqual([
            { id: 'm1' },
        ]);
    });

    it('refuses to drop a table that holds a row, a removal notice included', async () => {
        await up();
        await dataSource.query(
            `INSERT INTO "${TABLE}"
                ("message_id", "tenant_id", "organization_id", "user_id", "conversation_id", "created", "notice")
             VALUES ('m1', 't1', 'o1', 'u1', 'c1', '0000000000000001', 'access')`,
        );
        await expect(down()).rejects.toThrow('it holds protected answers');
        expect(await dataSource.query(`SELECT "message_id" FROM "${TABLE}"`)).toEqual([
            { message_id: 'm1' },
        ]);
    });
});
