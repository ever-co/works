import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ENTITIES } from '../_entities-inventory';
import { Conversation } from '../../entities/conversation.entity';
import { ConversationMessage } from '../../entities/conversation-message.entity';
import { ConversationRepository } from './conversation.repository';

/**
 * Opt in with WORKS_CHAT_TEST_PORT, WORKS_CHAT_TEST_USER (works_chat_<16 hex>)
 * and WORKS_CHAT_TEST_PASSWORD (64 hex). Use an unprivileged temporary login on
 * a disposable loopback PostgreSQL cluster with TEMP on database postgres.
 * Run from packages/agent with pnpm exec jest --runInBand conversation.postgres.integration
 * No external URL, migrations, extension installs or schema synchronization.
 * All fixtures live in session-local tables.
 */
const port = Number(process.env.WORKS_CHAT_TEST_PORT);
const run = process.env.WORKS_CHAT_TEST_PORT ? it : it.skip;

run('filters historical conversation lists and previews on PostgreSQL', async () => {
    const username = process.env.WORKS_CHAT_TEST_USER ?? '';
    const password = process.env.WORKS_CHAT_TEST_PASSWORD ?? '';
    if (
        !Number.isInteger(port) ||
        port < 1024 ||
        port > 65535 ||
        !/^works_chat_[a-f0-9]{16}$/.test(username) ||
        !/^[a-f0-9]{64}$/.test(password)
    ) {
        throw new Error('Provide disposable local conversation test credentials.');
    }
    const source = new DataSource({
        type: 'postgres',
        host: '127.0.0.1',
        port,
        database: 'postgres',
        username,
        password,
        entities: ENTITIES,
        installExtensions: false,
        synchronize: false,
        migrationsRun: false,
        connectTimeoutMS: 5000,
        logging: false,
    });
    await source.initialize();
    try {
        await source.transaction(async (manager) => {
            const rows = await manager.query(
                `SELECT current_user AS login FROM pg_roles WHERE rolname = current_user
                 AND inet_server_addr() = '127.0.0.1' AND NOT rolsuper AND NOT rolcreatedb
                 AND NOT rolcreaterole AND NOT rolbypassrls`,
            );
            expect(rows).toEqual([{ login: username }]);
            await manager.query('SET LOCAL search_path = pg_temp, pg_catalog');
            await manager.query(`CREATE TEMP TABLE conversations (
                id uuid PRIMARY KEY, "userId" uuid, "tenantId" uuid, "organizationId" uuid,
                title varchar(200), model varchar(100), "providerId" varchar(100), metadata text,
                kind varchar(24) DEFAULT 'direct', "titleSource" varchar(8), "agentId" uuid,
                "contextType" varchar(16), "contextId" uuid, "lastMessageAt" timestamp,
                "createdAt" timestamp DEFAULT now(), "updatedAt" timestamp
            ) ON COMMIT DROP`);
            await manager.query(`CREATE TEMP TABLE conversation_messages (
                id uuid PRIMARY KEY, "conversationId" uuid, content text, parts text,
                "authorType" varchar(16) DEFAULT 'user', "createdAt" timestamp DEFAULT now()
            ) ON COMMIT DROP`);
            const repository = new ConversationRepository(
                manager.getRepository(Conversation),
                manager.getRepository(ConversationMessage),
            );
            const userId = randomUUID();
            const scope = { tenantId: randomUUID(), organizationId: randomUUID() };
            const marker = 'urn:ever:conversation:display-only:v1';
            const receipt = {
                run: 'one',
                expiresAt: 1,
                proof: 'a'.repeat(64),
                digest: 'b'.repeat(64),
            };
            const note = { ...receipt, proof: 'short', digest: 'short' };
            let index = 0;
            const insert = (record: Partial<Conversation>) =>
                manager.query(
                    `INSERT INTO pg_temp.conversations (
                        id, "userId", "tenantId", "organizationId", title, metadata, model, "providerId", "updatedAt"
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                    [
                        randomUUID(),
                        record.userId ?? userId,
                        scope.tenantId,
                        record.organizationId ?? scope.organizationId,
                        record.title ?? 'Withheld',
                        record.metadata ? JSON.stringify(record.metadata) : null,
                        record.model ?? null,
                        record.providerId ?? null,
                        new Date(Date.UTC(2020, 0, ++index)),
                    ],
                );
            await insert({ title: 'First' });
            await insert({ title: 'Second', metadata: { note } });
            await insert({ userId: randomUUID(), title: 'Different owner' });
            await insert({ title: marker });
            await insert({ model: marker });
            await insert({ providerId: marker });
            await insert({ metadata: { extra: [{ handling: marker }] } });
            await insert({ metadata: { receipt } });
            await insert({ metadata: { answer: JSON.stringify(receipt, null, 2) } });

            const checkPages = async (named: boolean) => {
                for (const offset of [0, 1, 2]) {
                    const page = { limit: 1, offset };
                    const list = named
                        ? await repository.findSummariesByUser(userId, page, scope)
                        : await repository.findByUser(userId, page);
                    expect(list.total).toBe(2);
                    expect(list.conversations.map((c) => c.title)).toEqual(
                        ['Second', 'First'].slice(offset, offset + 1),
                    );
                    for (const row of list.conversations) expect(row.metadata).toBeUndefined();
                }
            };
            await checkPages(false);
            await insert({ organizationId: randomUUID(), title: 'Different organization' });
            await checkPages(true);

            const ids: string[] = [];
            for (const [content, parts] of [
                ['Visible', [{ note }]],
                ['Withheld', [{ handling: marker }]],
                ['Withheld', [{ receipt }]],
                ['Withheld', [{ answer: JSON.stringify(receipt) }]],
                ['x'.repeat(200) + marker, []],
                ['x'.repeat(200) + JSON.stringify(receipt), []],
            ]) {
                const id = randomUUID();
                ids.push(id);
                await manager.query(
                    'INSERT INTO pg_temp.conversation_messages (id, "conversationId", content, parts) VALUES ($1,$2,$3,$4)',
                    [randomUUID(), id, content, JSON.stringify(parts)],
                );
            }
            expect(await repository.firstMessagePreviews(ids)).toEqual(
                new Map([[ids[0], 'Visible']]),
            );
        });
    } finally {
        await source.destroy();
    }
});
