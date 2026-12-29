import { DataSource } from 'typeorm';
import { CreateContextFileRevisions1798940000000 } from '../1798940000000-CreateContextFileRevisions';

const TABLE = 'context_file_revisions';

describe('CreateContextFileRevisions1798940000000', () => {
    let dataSource: DataSource;
    const migration = new CreateContextFileRevisions1798940000000();
    const up = () => migration.up(dataSource.createQueryRunner());
    const down = () => migration.down(dataSource.createQueryRunner());
    const exists = () => dataSource.createQueryRunner().hasTable(TABLE);
    const rows = () => dataSource.query(`SELECT "id" FROM "${TABLE}" ORDER BY "id"`);
    const insert = (id: string, userId: string, agentId: string) =>
        dataSource.query(
            `INSERT INTO "${TABLE}"
                ("id", "userId", "targetType", "targetId", "agentId", "fileKey", "body", "contentHash", "authorKind", "startedAt", "savedAt")
             VALUES (?, ?, 'agent', ?, ?, 'SOUL.md', 'Be kind.', 'hash', 'user', 1, 1)`,
            [id, userId, agentId, agentId],
        );

    beforeEach(async () => {
        dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [] });
        await dataSource.initialize();
        await dataSource.query('PRAGMA foreign_keys = ON');
        for (const table of ['users', 'agents']) {
            await dataSource.query(`CREATE TABLE "${table}" ("id" varchar PRIMARY KEY NOT NULL)`);
        }
        await dataSource.query(`INSERT INTO "users" ("id") VALUES ('sara'), ('karl')`);
        await dataSource.query(`INSERT INTO "agents" ("id") VALUES ('scout'), ('writer')`);
    });

    afterEach(async () => {
        await dataSource.destroy();
    });

    it('creates an empty table whose rows go with their Agent and with their owner', async () => {
        await up();
        expect(await rows()).toEqual([]);

        await insert('r1', 'sara', 'scout');
        await insert('r2', 'sara', 'writer');
        await insert('r3', 'karl', 'writer');

        await dataSource.query(`DELETE FROM "agents" WHERE "id" = 'scout'`);
        expect(await rows()).toEqual([{ id: 'r2' }, { id: 'r3' }]);
        await dataSource.query(`DELETE FROM "users" WHERE "id" = 'sara'`);
        expect(await rows()).toEqual([{ id: 'r3' }]);
    });

    it('runs up, down and up again, and twice in a row', async () => {
        await up();
        await up();
        expect(await exists()).toBe(true);
        await down();
        await down();
        expect(await exists()).toBe(false);
        await up();
        expect(await exists()).toBe(true);
    });
});
