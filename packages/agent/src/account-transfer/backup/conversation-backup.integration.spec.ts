import { createHash, randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import JSZip from 'jszip';
import { DataSource, Table } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { ENTITIES } from '../../database/_entities-inventory';
import { BackupArchiveWriter } from './backup-archive-writer';
import { TypeOrmBackupRowSource } from './backup-row-source';
import { BACKUP_COLLECTORS } from './collectors';
import type { BackupCollectContext, BackupEntityQuery } from './collectors/collector.types';

async function withConversations(test: (dataSource: DataSource) => Promise<void>): Promise<void> {
    const dataSource = new DataSource({
        type: 'better-sqlite3',
        database: ':memory:',
        entities: ENTITIES,
        synchronize: false,
        logging: false,
    });
    try {
        await dataSource.initialize();
        // Create exactly the table the collector reads from registered metadata. No
        // unrelated users, organizations, secrets or server processes are involved.
        const runner = dataSource.createQueryRunner();
        try {
            await runner.createTable(
                Table.create(dataSource.getMetadata('Conversation'), dataSource.driver),
                false,
                false,
                false,
            );
        } finally {
            await runner.release();
        }
        await test(dataSource);
    } finally {
        if (dataSource.isInitialized) await dataSource.destroy();
    }
}

function contextFor(
    source: TypeOrmBackupRowSource,
    scope: BackupCollectContext['scope'],
    includeFullHistory: boolean,
): BackupCollectContext {
    return {
        source,
        scope,
        pageSize: 1,
        includeFullHistory,
        now: new Date('2026-09-17T00:00:00.000Z'),
        enqueueFile: () => undefined,
        registerIds: () => undefined,
        idsFor: () => [],
        shouldStop: () => false,
        heartbeat: () => Promise.resolve(),
    };
}

async function checkArchive(organizationId: string | null, fullHistory: boolean) {
    await withConversations(async (dataSource) => {
        const source = new TypeOrmBackupRowSource(dataSource);
        const clean = randomUUID();
        const labelled = randomUUID();
        const historical = randomUUID();
        const legacy = randomUUID();
        const lastMessageAt = new Date('2026-09-16T12:15:00Z');
        const base = { tenantId: randomUUID(), organizationId, userId: randomUUID() };
        const marked = 'SYNTHETIC_PROTECTED_TITLE';
        const receipt = {
            run: 'private',
            expiresAt: 1,
            digest: 'a'.repeat(64),
            proof: 'b'.repeat(64),
        };
        const repository = dataSource.getRepository('Conversation');
        await repository.insert([
            { ...base, id: clean, title: 'Release notes', metadata: { aiTitle: true } },
            {
                ...base,
                id: labelled,
                title: marked,
                providerId: DISPLAY_ONLY_CONTEXT,
                lastMessageAt,
            },
            {
                ...base,
                id: historical,
                title: marked,
                metadata: { nested: JSON.stringify(receipt) },
            },
            { ...base, id: randomUUID(), title: 'Other member', userId: randomUUID() },
            { ...base, id: randomUUID(), title: 'Other tenant', tenantId: randomUUID() },
            { ...base, id: legacy, title: 'No tenant', tenantId: null },
            {
                ...base,
                id: randomUUID(),
                title: 'Other organization',
                organizationId: randomUUID(),
            },
        ]);
        const context = contextFor(source, base, fullHistory);
        const collector = BACKUP_COLLECTORS.get('communication')!;
        const plan = (await collector.plan(context)).find(
            (file) => file.file === 'conversations.jsonl',
        )!;
        const writer = new BackupArchiveWriter({
            maxArchiveBytes: 1024 * 1024,
            maxAttachmentBytes: 512 * 1024,
            maxFileBytes: 512 * 1024,
        });
        // Consume while archiver writes, then verify the completed ZIP and the checksum
        // of the uncompressed JSONL. A truncated read must fail the test.
        const bytes = buffer(writer.stream);
        const file = 'data/communication/conversations.jsonl';
        const entry = await writer.addJsonlEntry(file, collector.rows(context, plan));
        await writer.addChecksums();
        const summary = await writer.close();
        const zip = await bytes;
        expect(zip.length).toBeGreaterThan(0);
        expect(zip.length).toBe(summary.bytes);
        expect(createHash('sha256').update(zip).digest('hex')).toBe(summary.sha256);
        const archive = await JSZip.loadAsync(zip, { checkCRC32: true });
        const serialized = await archive.file(file)!.async('string');
        const checksum = createHash('sha256').update(serialized).digest('hex');
        expect(await archive.file('checksums.txt')!.async('string')).toBe(`${checksum}  ${file}\n`);
        const emitted: Record<string, unknown>[] = serialized
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line));
        expect(entry.records).toBe(emitted.length);
        const expected = [clean, labelled, historical];
        if (organizationId === null) expected.push(legacy);
        expect(emitted.map((row) => row.id).sort()).toEqual(expected.sort());
        expect(checksum).toBe(entry.sha256);
        // Keep only the existing history fields on both forms of protected summary.
        for (const id of [labelled, historical]) {
            expect(emitted.find((row) => row.id === id)).toEqual({
                ...base,
                id,
                createdAt: expect.any(String),
                updatedAt: expect.any(String),
                lastMessageAt: id === labelled ? expect.stringMatching(/^2026-09-16/) : null,
            });
        }
        if (organizationId === null) {
            expect(emitted.find((row) => row.id === legacy)).toMatchObject({
                userId: base.userId,
                tenantId: null,
                organizationId: null,
                title: 'No tenant',
            });
        }
        expect(serialized).not.toContain(marked);
        expect(serialized).not.toContain(DISPLAY_ONLY_CONTEXT);
        expect(serialized).not.toContain(receipt.proof);
        expect(emitted.find((row) => row.id === clean)).toMatchObject({
            ...base,
            title: 'Release notes',
            metadata: { wasSet: true },
        });
        expect(await repository.findOneBy({ id: historical })).toMatchObject({ title: marked });
    });
}

it.each([
    { scope: 'organization', fullHistory: false },
    { scope: 'organization', fullHistory: true },
    { scope: 'personal', fullHistory: false },
    { scope: 'personal', fullHistory: true },
])(
    'keeps only safe conversation history in the downloaded workspace archive ($scope, full history $fullHistory)',
    async ({ scope, fullHistory }) => {
        await checkArchive(scope === 'personal' ? null : randomUUID(), fullHistory);
    },
);

it('matches personal and organization tenant ownership before conversation paging', async () => {
    await withConversations(async (dataSource) => {
        const source = new TypeOrmBackupRowSource(dataSource);
        const userId = randomUUID();
        const tenantId = randomUUID();
        const organizationId = randomUUID();
        const personal = randomUUID();
        const legacy = randomUUID();
        const org = randomUUID();
        const unassigned = randomUUID();
        const repository = dataSource.getRepository('Conversation');
        await repository.insert([
            { userId, id: personal, tenantId, organizationId: null },
            { userId, id: legacy, tenantId: null, organizationId: null },
            { userId, id: org, tenantId, organizationId },
            { userId, id: unassigned, tenantId: null, organizationId },
            { userId, id: randomUUID(), tenantId: randomUUID(), organizationId: null },
            { userId, id: randomUUID(), tenantId: randomUUID(), organizationId },
            { userId: randomUUID(), id: randomUUID(), tenantId: null, organizationId: null },
        ]);

        const collector = BACKUP_COLLECTORS.get('communication')!;
        for (const [scope, expected] of [
            [{ userId, tenantId, organizationId: null }, [personal, legacy]],
            [{ userId, tenantId: null, organizationId: null }, [legacy]],
            [{ userId, tenantId, organizationId }, [org]],
            [{ userId, tenantId: null, organizationId }, [unassigned]],
        ] as const) {
            const context = contextFor(source, scope, true);
            const plan = (await collector.plan(context)).find(
                (file) => file.file === 'conversations.jsonl',
            )!;
            const ids: unknown[] = [];
            for (let offset = 0; offset <= expected.length; offset++) {
                const page = await source.page(plan.query, offset, 1);
                ids.push(...page.map((row) => row.id));
            }
            expect(ids.sort()).toEqual([...expected].sort());
        }
    });
});

it('refuses conversation exports with incomplete or blank ownership', async () => {
    await withConversations(async (dataSource) => {
        const source = new TypeOrmBackupRowSource(dataSource);
        const equals = { userId: randomUUID(), organizationId: randomUUID() };
        const conversationTenantId = randomUUID();
        const incomplete: Omit<BackupEntityQuery, 'entity'>[] = [
            { equals },
            { equals, conversationTenantId: ' ' },
            { equals: { userId: equals.userId }, conversationTenantId },
            { equals: { organizationId: equals.organizationId }, conversationTenantId },
            { equals: { ...equals, userId: '' }, conversationTenantId },
            { equals: { ...equals, organizationId: '' }, conversationTenantId },
        ];
        for (const scope of incomplete) {
            await expect(source.page({ entity: 'Conversation', ...scope }, 0, 1)).rejects.toThrow(
                'conversation backup',
            );
        }
    });
});
