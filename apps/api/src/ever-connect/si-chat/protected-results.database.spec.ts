import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource, EntitySchema, Table, TableForeignKey } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { PluginSecretEncService } from '@ever-works/agent/plugins';
import { CreateEverSiChatResults1798510000000 } from '../../migrations/1798510000000-CreateEverSiChatResults';
import { exerciseRetention } from './jobs/retention.helper-spec';
import { RemovalSweepJob } from './jobs/removal-sweep.job';
import { ProtectedResults, type CurrentAuthority } from './protected-results';
import type { ChatMessage, ProtectedAnswer } from './result-policy';

const postgresPort = process.env.WORKS_RESULT_TEST_PORT;

async function source(driver: 'postgres' | 'better-sqlite3') {
    // Register the join and scope columns so TypeORM exercises metadata-aware alias replacement.
    const id = { type: 'varchar' as const };
    const entities = [
        new EntitySchema({
            name: 'Conversation',
            tableName: 'conversations',
            columns: { id: { ...id, primary: true }, tenantId: id, organizationId: id, userId: id },
        }),
        new EntitySchema({
            name: 'ConversationMessage',
            tableName: 'conversation_messages',
            columns: {
                id: { ...id, primary: true },
                conversationId: id,
                tenantId: id,
                organizationId: id,
            },
        }),
    ];
    if (driver === 'better-sqlite3') {
        return new DataSource({ type: driver, database: ':memory:', entities });
    }
    const username = process.env.WORKS_RESULT_TEST_USER ?? '';
    const password = process.env.WORKS_RESULT_TEST_PASSWORD ?? '';
    const port = Number(postgresPort);
    if (
        !Number.isInteger(port) ||
        port < 1024 ||
        port > 65535 ||
        !/^works_result_[a-f0-9]{16}$/.test(username) ||
        !/^[a-f0-9]{64}$/.test(password)
    ) {
        throw new Error('Provide disposable local result test credentials.');
    }
    return new DataSource({
        type: driver,
        host: '127.0.0.1',
        port,
        username,
        password,
        database: username,
        entities: (await import('@ever-works/agent/database')).ENTITIES,
        uuidExtension: 'pgcrypto',
        synchronize: false,
        installExtensions: false,
        migrationsRun: false,
        connectTimeoutMS: 5000,
        logging: false,
    });
}

async function setup(db: DataSource, message: ChatMessage) {
    const pg = db.options.type === 'postgres';
    if (pg) {
        const rows = await db.query(`SELECT current_user AS login FROM pg_roles WHERE
            rolname = current_user AND current_user = current_database() AND current_user = current_schema()
            AND inet_server_addr() = '127.0.0.1' AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
            AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit
            AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = current_schema()::regnamespace)`);
        expect(rows).toEqual([{ login: process.env.WORKS_RESULT_TEST_USER }]);
        // Use the actual registered parent entities and the configured driver naming strategy.
        // Do not create unrelated product tables, their foreign keys or secondary indexes.
        const runner = db.createQueryRunner();
        try {
            for (const name of [
                'conversations',
                'conversation_messages',
                'conversation_participants',
            ]) {
                const parent = Table.create(db.getMetadata(name), db.driver);
                await runner.createTable(parent, false, false, false);
            }
            // Exercise the same parent key locks and cascade as the registered
            // message and participant relations without creating unrelated tables.
            for (const table of ['conversation_messages', 'conversation_participants']) {
                await runner.createForeignKey(
                    table,
                    new TableForeignKey({
                        columnNames: ['conversationId'],
                        referencedTableName: 'conversations',
                        referencedColumnNames: ['id'],
                        onDelete: 'CASCADE',
                    }),
                );
            }
        } finally {
            await runner.release();
        }
    } else {
        // Only on a fresh isolated database and schema. CREATE TABLE fails if any fixture exists.
        const id = 'varchar(64)';
        await db.query(`CREATE TABLE conversations (
        id ${id} PRIMARY KEY, "tenantId" ${id}, "organizationId" ${id}, "userId" ${id},
        "lastMessageAt" text, kind text DEFAULT 'direct', "contextType" text, "contextId" ${id}, "agentId" ${id})`);
        await db.query(`CREATE TABLE conversation_messages (
        id ${id} PRIMARY KEY, "conversationId" ${id} REFERENCES conversations(id) ON DELETE CASCADE, "createdAt" text DEFAULT CURRENT_TIMESTAMP,
        "tenantId" ${id}, "organizationId" ${id}, content text, role text DEFAULT 'assistant',
        "authorType" text DEFAULT 'system', "authorId" ${id}, parts text, attachments text,
        mentions text, "replyToMessageId" ${id}, status text DEFAULT 'sent')`);
        await db.query(`CREATE TABLE conversation_participants (
        "conversationId" ${id} REFERENCES conversations(id) ON DELETE CASCADE, "tenantId" ${id}, "organizationId" ${id}, "participantType" text, "participantId" ${id}, "leftAt" text, "joinedAt" text)`);
    }
    const args = pg ? '$1,$2,$3,$4' : '?,?,?,?';
    const { conversationId, messageId, tenantId, organizationId, userId } = message;
    await db.query(
        `INSERT INTO conversations (id,"tenantId","organizationId","userId") VALUES (${args})`,
        [conversationId, tenantId, organizationId, userId],
    );
    await db.query(
        `INSERT INTO conversation_messages (id,"conversationId","tenantId","organizationId",content,role,"authorType") VALUES (${args},${pg ? '$5' : '?'}, 'assistant', 'system')`,
        [messageId, conversationId, tenantId, organizationId, DISPLAY_ONLY_CONTEXT],
    );
    await checkMigration(db);
    await expect(
        db
            .createQueryBuilder()
            .insert()
            .into('ever_si_chat_results')
            .values({
                message_id: randomUUID(),
                tenant_id: tenantId,
                organization_id: organizationId,
                user_id: userId,
                conversation_id: conversationId,
                created: '0000000000000001',
            })
            .execute(),
    ).rejects.toMatchObject({ code: pg ? '23503' : 'SQLITE_CONSTRAINT_FOREIGNKEY' });
}

// TypeORM's PostgreSQL table introspection can return columns in heap order. Check
// the actual index key positions on both engines, including after a migration replay.
async function indexColumns(db: DataSource, name: string) {
    const sql =
        db.options.type === 'postgres'
            ? `SELECT pg_get_indexdef(indexrelid, n, true) AS name
         FROM pg_index, generate_series(1, indnkeyatts) n
         WHERE indexrelid = $1::regclass ORDER BY n`
            : 'SELECT name FROM pragma_index_info(?) ORDER BY seqno';
    const rows = await db.query<Array<{ name: string }>>(sql, [name]);
    return rows.map((row) => row.name);
}

async function checkMigration(db: DataSource) {
    const pg = db.options.type === 'postgres';
    const runner = db.createQueryRunner();
    const migration = new CreateEverSiChatResults1798510000000();
    try {
        await migration.up(runner);
        const table = await runner.getTable('ever_si_chat_results');
        expect(table?.indices.map((index) => index.name).sort()).toEqual([
            'idx_ever_si_chat_active',
            'idx_ever_si_chat_due',
            'idx_ever_si_chat_member',
        ]);
        expect(await indexColumns(db, 'idx_ever_si_chat_active')).toEqual([
            'tenant_id',
            'organization_id',
            'notice',
            'message_id',
        ]);
        expect(await indexColumns(db, 'idx_ever_si_chat_member')).toEqual([
            'tenant_id',
            'organization_id',
            'user_id',
            'notice',
            'message_id',
        ]);
        expect(table?.primaryColumns.map((column) => column.name)).toEqual(['message_id']);
        expect(table?.findColumnByName('message_id')?.type).toBe(pg ? 'uuid' : 'varchar');
        if (!pg) expect(table?.findColumnByName('message_id')?.length).toBe('64');
        expect(table?.foreignKeys).toEqual([
            expect.objectContaining({
                referencedTableName: expect.stringMatching(/conversation_messages$/),
                columnNames: ['message_id'],
                referencedColumnNames: ['id'],
                onDelete: 'CASCADE',
            }),
        ]);
    } finally {
        await runner.release();
    }
}

function answer(marker: string): ProtectedAnswer {
    return {
        answer: marker,
        results: [
            { requestId: randomUUID(), kind: 'evidence', dataTypes: ['tasks'], payload: marker },
        ],
    };
}

async function exercise(driver: 'postgres' | 'better-sqlite3') {
    const settings = process.env;
    const db = await source(driver);
    const message = {
        tenantId: randomUUID(),
        organizationId: randomUUID(),
        userId: randomUUID(),
        conversationId: randomUUID(),
        messageId: 'a' + randomUUID().slice(1),
    };
    const opts = { EVER_WORKS_SI_CHAT_ENABLED: 'true' };
    const active: CurrentAuthority = (member) =>
        Promise.resolve({
            ...member,
            membershipEpoch: 1,
            tieEpoch: 1,
            sendChoicesVersion: 'first',
            grants: { tasks: 1 },
        });
    try {
        process.env = {
            ...settings,
            PLUGIN_SECRET_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
        };
        await db.initialize();
        await setup(db, message);
        const store = ProtectedResults.create(db, new PluginSecretEncService(), active, opts)!;
        const writers = await Promise.all([store.begin(message), store.begin(message)]);
        const inputs = [answer('synthetic-a'), answer('synthetic-b')];
        const attempts = await Promise.allSettled(
            writers.map((save, index) => save(inputs[index])),
        );
        expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        const winner = attempts.findIndex((x) => x.status === 'fulfilled');
        // Replay the migration on a populated table. Indexes, FK and the winning answer survive.
        await checkMigration(db);
        expect(await store.read(message)).toEqual({
            handling: DISPLAY_ONLY_CONTEXT,
            ...inputs[winner],
        });
        await expect(store.read({ ...message, userId: randomUUID() })).rejects.toThrow();
        await expect(
            store.read({ ...message, messageId: message.messageId.toUpperCase() }),
        ).rejects.toThrow();

        // The global catch-up needs only the retained row, even after losing its original event.
        // Jump one hour past the save so the default 30-minute check is due without waiting.
        // Both scheduled calls use this clock. The later member event ignores due times.
        const later = () => Date.now() + 60 * 60000;
        const scheduled = ProtectedResults.create(
            db,
            new PluginSecretEncService(),
            active,
            opts,
            later,
        );
        if (!scheduled) throw new Error('Expected enabled protected results');
        const unattended = new RemovalSweepJob(scheduled);
        expect(await unattended.catchUpAll()).toEqual({ checked: 1, removed: 0, pending: 0 });
        expect(await unattended.catchUpAll()).toEqual({ checked: 0, removed: 0, pending: 0 });

        // Both readers see the live row before either can finish its authorization check.
        let release!: () => void;
        const gate = new Promise<void>((complete) => {
            release = complete;
        });
        let checks = 0;
        const revoked: CurrentAuthority = async () => {
            if (++checks === 2) release();
            await gate;
            return null;
        };
        const sweep = () =>
            new RemovalSweepJob(
                ProtectedResults.create(db, new PluginSecretEncService(), revoked, opts)!,
            ).memberLeft(message);
        const counts = await Promise.all([sweep(), sweep()]);
        expect(counts.map((x) => x.pending)).toEqual([0, 0]);
        expect(counts[0].removed + counts[1].removed).toBe(1);
        expect(await store.read(message)).toEqual({
            handling: DISPLAY_ONLY_CONTEXT,
            removed: 'access',
        });
        expect(
            await db.query('SELECT notice, payload, lineage, due FROM ever_si_chat_results'),
        ).toEqual([{ notice: 'access', payload: null, lineage: null, due: null }]);
        await expect(writers[0](inputs[0])).rejects.toThrow('Protected answer unavailable');
        await db.query(
            `INSERT INTO conversation_participants ("conversationId","participantId","participantType","joinedAt")
             VALUES (${driver === 'postgres' ? '$1,$2' : '?,?'}, 'user', CURRENT_TIMESTAMP)`,
            [message.conversationId, randomUUID()],
        );
        await expect(store.begin(message)).rejects.toThrow('Protected answer unavailable');
        await expect(store.read(message)).rejects.toThrow('Protected answer unavailable');
        await exerciseRetention(
            db,
            async (target) => {
                const save = await store.begin(target);
                await save(answer('synthetic-retention'));
            },
            message,
        );
    } finally {
        process.env = settings;
        if (db.isInitialized) await db.destroy();
    }
}

it(
    'preserves one answer and counts one retirement under contention on SQLite',
    () => exercise('better-sqlite3'),
    30000,
);
const postgres = postgresPort ? it : it.skip;
postgres(
    'preserves one answer and counts one retirement under contention on isolated PostgreSQL',
    () => exercise('postgres'),
    30000,
);
