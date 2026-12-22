import { createHash, randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import JSZip from 'jszip';
import { DataSource, Table } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { ENTITIES } from '../../database/_entities-inventory';
import { BackupArchiveWriter } from './backup-archive-writer';
import { TypeOrmBackupRowSource } from './backup-row-source';
import { BACKUP_COLLECTORS } from './collectors';
import type { BackupCollectContext } from './collectors/collector.types';

it('keeps only safe conversation history in the downloaded workspace archive', async () => {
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
        const source = new TypeOrmBackupRowSource(dataSource);
        const clean = randomUUID();
        const labelled = randomUUID();
        const historical = randomUUID();
        const organizationId = randomUUID();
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
            { ...base, id: labelled, title: marked, providerId: DISPLAY_ONLY_CONTEXT },
            {
                ...base,
                id: historical,
                title: marked,
                metadata: { nested: JSON.stringify(receipt) },
            },
            { ...base, id: randomUUID(), title: 'Other member', userId: randomUUID() },
            {
                ...base,
                id: randomUUID(),
                title: 'Other organization',
                organizationId: randomUUID(),
            },
        ]);
        const context: BackupCollectContext = {
            source,
            scope: base,
            pageSize: 1,
            includeFullHistory: false,
            now: new Date('2026-09-17T00:00:00.000Z'),
            enqueueFile: () => undefined,
            registerIds: () => undefined,
            idsFor: () => [],
            shouldStop: () => false,
            heartbeat: () => Promise.resolve(),
        };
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
        expect(emitted.map((row) => row.id).sort()).toEqual([clean, labelled, historical].sort());
        expect(serialized).not.toContain(marked);
        expect(serialized).not.toContain(DISPLAY_ONLY_CONTEXT);
        expect(serialized).not.toContain(receipt.proof);
        expect(emitted.find((row) => row.id === clean)).toMatchObject({
            title: 'Release notes',
            metadata: { wasSet: true },
        });
        expect(await repository.findOneBy({ id: historical })).toMatchObject({ title: marked });
    } finally {
        if (dataSource.isInitialized) await dataSource.destroy();
    }
});
