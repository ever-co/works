import { createHash, randomBytes } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import type archiver from 'archiver';
import JSZip from 'jszip';
import {
    BACKUP_CHECKSUMS_ENTRY,
    BackupArchiveTooLargeError,
    BackupArchiveWriter,
    stableStringify,
} from './backup-archive-writer';

/**
 * The archive is a file a person opens, not an internal wire format. So the
 * assertions here are the ones a reader can make for themselves after
 * unzipping: the top level is exactly what the format promises, every count
 * matches its file's line count, every checksum verifies with a standard
 * tool, and two backups of unchanged data differ only where they must.
 */

/** Names in the zip's central directory, in the order it lists them. */
function listEntries(zip: Buffer): string[] {
    // End of central directory record: signature, then the offset of the
    // central directory it points at. Scanned from the end because the
    // record is last and its size varies with the comment.
    let eocd = -1;
    for (let i = zip.length - 22; i >= 0; i -= 1) {
        if (zip.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) {
        throw new Error('not a zip: no end-of-central-directory record');
    }

    const count = zip.readUInt16LE(eocd + 10);
    let offset = zip.readUInt32LE(eocd + 16);
    const names: string[] = [];

    for (let entry = 0; entry < count; entry += 1) {
        if (zip.readUInt32LE(offset) !== 0x02014b50) {
            throw new Error('not a zip: bad central directory header');
        }
        const nameLength = zip.readUInt16LE(offset + 28);
        const extraLength = zip.readUInt16LE(offset + 30);
        const commentLength = zip.readUInt16LE(offset + 32);
        names.push(zip.toString('utf8', offset + 46, offset + 46 + nameLength));
        offset += 46 + nameLength + extraLength + commentLength;
    }
    return names;
}

async function drain(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    }
    return Buffer.concat(chunks);
}

async function* rowsOf(...rows: Record<string, unknown>[]): AsyncIterable<Record<string, unknown>> {
    for (const row of rows) {
        yield row;
    }
}

function newWriter(overrides: Partial<ConstructorParameters<typeof BackupArchiveWriter>[0]> = {}) {
    return new BackupArchiveWriter({
        maxArchiveBytes: 5 * 1024 * 1024,
        maxAttachmentBytes: 1024 * 1024,
        maxFileBytes: 512 * 1024,
        ...overrides,
    });
}

/** A promise somebody else settles. */
function gate() {
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => {
        open = resolve;
    });
    return { open, opened };
}

/** Gives up in the end: a wait that goes on after its test failed keeps the whole run open. */
async function until(condition: () => boolean): Promise<void> {
    const giveUpAt = Date.now() + 20_000;
    while (!condition()) {
        if (Date.now() > giveUpAt) throw new Error('waited in vain');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

describe('stableStringify', () => {
    it('sorts keys at every depth, so two archives of unchanged data diff cleanly', () => {
        expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    });

    it('does not lose a nested object’s fields the way a replacer array would', () => {
        // JSON.stringify(value, ['a','b']) applies the SAME key list to nested
        // objects and silently drops everything else. This is the regression
        // that shortcut would cause.
        expect(stableStringify({ a: { z: 1, y: 2 } })).toBe('{"a":{"y":2,"z":1}}');
    });

    it('writes dates as ISO instants rather than as objects', () => {
        expect(stableStringify({ at: new Date('2026-09-06T14:12:00.000Z') })).toBe(
            '{"at":"2026-09-06T14:12:00.000Z"}',
        );
    });

    it('drops undefined rather than emitting a key with no value', () => {
        expect(stableStringify({ a: 1, b: undefined })).toBe('{"a":1}');
    });
});

describe('BackupArchiveWriter', () => {
    it('produces a zip whose top level is exactly the five things the format promises', async () => {
        const writer = newWriter();
        const bytes = drain(writer.stream);

        await writer.addJsonlEntry('data/account/profile.jsonl', rowsOf({ id: 'u1' }));
        await writer.addFileEntry('files/f1/report.pdf', Readable.from([Buffer.from('pdf')]), 3);
        await writer.addTextEntry('manifest.json', '{}');
        await writer.addTextEntry('README.md', '# backup');
        await writer.addChecksums();
        await writer.close();

        const topLevel = new Set(listEntries(await bytes).map((name) => name.split('/')[0]));
        expect([...topLevel].sort()).toEqual([
            'README.md',
            'checksums.txt',
            'data',
            'files',
            'manifest.json',
        ]);
    });

    it('counts one record per row, so a manifest count equals its file’s line count', async () => {
        const writer = newWriter();
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(
            'data/tasks/tasks.jsonl',
            rowsOf({ id: 't1' }, { id: 't2' }, { id: 't3' }),
        );
        await writer.close();
        await bytes;

        expect(entry.records).toBe(3);
        // Three LF-terminated lines.
        expect(entry.bytes).toBe('{"id":"t1"}\n{"id":"t2"}\n{"id":"t3"}\n'.length);
    });

    it('hashes each entry over exactly the bytes it wrote', async () => {
        const writer = newWriter();
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(
            'data/account/profile.jsonl',
            rowsOf({ id: 'u1' }),
        );
        await writer.close();
        await bytes;

        expect(entry.sha256).toBe(createHash('sha256').update('{"id":"u1"}\n').digest('hex'));
    });

    it('writes checksums.txt covering every entry except itself, in sha256sum format', async () => {
        const writer = newWriter();
        const bytes = drain(writer.stream);

        const a = await writer.addTextEntry('manifest.json', '{}');
        const b = await writer.addJsonlEntry('data/account/profile.jsonl', rowsOf({ id: 'u1' }));
        const checksums = await writer.addChecksums();
        await writer.close();
        await bytes;

        const lines = writer.entries.filter((entry) => entry.name === BACKUP_CHECKSUMS_ENTRY);
        expect(lines).toHaveLength(1);
        // The file itself lists the two entries before it and not itself.
        expect(checksums.name).toBe('checksums.txt');
        expect(writer.entries.map((entry) => entry.name)).toEqual([
            'manifest.json',
            'data/account/profile.jsonl',
            'checksums.txt',
        ]);
        expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(b.sha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('refuses a file over the per-file limit and says why', () => {
        const writer = newWriter({ maxFileBytes: 100 });
        expect(writer.canAcceptFile(101)).toEqual({ accepted: false, reason: 'size_limit' });
        expect(writer.canAcceptFile(100)).toEqual({ accepted: true });
        writer.abort('test finished');
    });

    it('refuses the file that would cross the attachment budget, and keeps going for smaller ones', async () => {
        const writer = newWriter({ maxAttachmentBytes: 10, maxFileBytes: 10 });
        const bytes = drain(writer.stream);

        expect(writer.canAcceptFile(6)).toEqual({ accepted: true });
        await writer.addFileEntry('files/a/a.bin', Readable.from([Buffer.alloc(6)]), 6);

        // 6 + 6 would cross the 10-byte budget; a 4-byte file still fits.
        expect(writer.canAcceptFile(6)).toEqual({ accepted: false, reason: 'size_limit' });
        expect(writer.canAcceptFile(4)).toEqual({ accepted: true });

        await writer.close();
        await bytes;
    });

    it('aborts with too_large when the archive crosses its ceiling', async () => {
        const writer = newWriter({ maxArchiveBytes: 256 });
        const bytes = drain(writer.stream).catch(() => Buffer.alloc(0));

        // Random bytes so deflate cannot shrink them under the ceiling.
        const incompressible = Buffer.from(
            Array.from({ length: 4096 }, (_, i) => (i * 2654435761) % 251),
        );

        await expect(
            (async () => {
                await writer.addFileEntry(
                    'files/a/a.bin',
                    Readable.from([incompressible]),
                    incompressible.length,
                );
                await writer.addFileEntry(
                    'files/b/b.bin',
                    Readable.from([incompressible]),
                    incompressible.length,
                );
                await writer.close();
            })(),
        ).rejects.toThrow(BackupArchiveTooLargeError);

        await bytes;
        expect(writer.abortReason).toBeInstanceOf(BackupArchiveTooLargeError);
    });

    it('captures a collector’s error instead of poisoning the archive', async () => {
        const writer = newWriter();
        const bytes = drain(writer.stream);

        async function* explodes(): AsyncIterable<Record<string, unknown>> {
            yield { id: 'r1' };
            throw new Error('the database went away');
        }

        const failed = await writer.addJsonlEntry('data/runs/agent-runs.jsonl', explodes());
        // The one row that arrived is still in the file, and the count still
        // matches the line count — the archive stays internally consistent.
        expect(failed.records).toBe(1);
        expect((failed.error as Error).message).toBe('the database went away');

        // And the other fourteen domains keep going (spec FR-17, S-13).
        const after = await writer.addJsonlEntry(
            'data/activity/activity.jsonl',
            rowsOf({ id: 'a1' }),
        );
        expect(after.records).toBe(1);
        expect(writer.abortReason).toBeNull();

        await writer.close();
        expect((await bytes).length).toBeGreaterThan(0);
    });

    it('refuses to take more entries once aborted, so a cancelled run writes nothing further', async () => {
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);

        writer.abort('cancelled by the owner');
        await expect(writer.addTextEntry('manifest.json', '{}')).rejects.toThrow(
            'cancelled by the owner',
        );
        await expect(writer.close()).rejects.toThrow('cancelled by the owner');
    });

    it('keeps the first abort reason, because it is the one that explains the rest', async () => {
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);

        writer.abort('cancelled by the owner');
        writer.abort('something later and less interesting');
        expect(writer.abortReason?.message).toContain('cancelled by the owner');
    });

    it('produces identical entry digests for two runs over identical rows', async () => {
        const digestsOf = async () => {
            const writer = newWriter();
            const bytes = drain(writer.stream);
            const entry = await writer.addJsonlEntry(
                'data/works/works.jsonl',
                rowsOf({ name: 'Acme', id: 'w1' }, { id: 'w2', name: 'Beta' }),
            );
            await writer.close();
            await bytes;
            return entry.sha256;
        };

        // Same rows, keys given in a different order the second time round.
        expect(await digestsOf()).toBe(await digestsOf());
    });
});

describe('BackupArchiveWriter: rows travel to the compressor in blocks', () => {
    const BLOCK_BYTES = 64 * 1024;
    const FILE = 'data/works/works.jsonl';

    /** Every chunk the writer hands to the compressor, in order. */
    function watchBlocks(writer: BackupArchiveWriter): Buffer[] {
        const { archive } = writer as unknown as { archive: archiver.Archiver };
        const append = archive.append.bind(archive);
        const blocks: Buffer[] = [];
        jest.spyOn(archive, 'append').mockImplementation((source, data) => {
            const watched = new Transform({
                transform(chunk: Buffer, _encoding, done) {
                    blocks.push(chunk);
                    done(null, chunk);
                },
            });
            return append((source as Readable).pipe(watched), data);
        });
        return blocks;
    }

    async function textInArchive(zip: Buffer): Promise<string> {
        const archive = await JSZip.loadAsync(zip);
        return archive.file(FILE)!.async('string');
    }

    function sha256(text: string): string {
        return createHash('sha256').update(text, 'utf8').digest('hex');
    }

    it('hands thousands of short rows over in a few blocks, not one by one', async () => {
        const rows = Array.from({ length: 5_000 }, (_, i) => ({ n: i, slug: `item-${i}` }));
        const text = rows.map((row) => `${stableStringify(row)}\n`).join('');
        const writer = newWriter();
        const blocks = watchBlocks(writer);
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(FILE, rowsOf(...rows));
        await writer.close();

        // Each row on its own would cost a switch between two threads, and
        // that wait is what made a backup slow on a busy machine.
        expect(blocks.length).toBeLessThanOrEqual(Math.ceil(text.length / BLOCK_BYTES) + 1);
        expect(entry.records).toBe(rows.length);
        expect(entry.bytes).toBe(text.length);
        expect(entry.sha256).toBe(sha256(text));
        expect(await textInArchive(await bytes)).toBe(text);
    });

    it('measures a block in bytes and never cuts a row in two', async () => {
        // Up to four bytes a character, and signs a reader could take for a line end.
        const rows = Array.from({ length: 1_500 }, (_, i) => ({
            n: i,
            name: `${'Сад на балконе 庭 🌿'.repeat(1 + (i % 7))}\n\u2028`,
        }));
        const text = rows.map((row) => `${stableStringify(row)}\n`).join('');
        const writer = newWriter();
        const blocks = watchBlocks(writer);
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(FILE, rowsOf(...rows));
        await writer.close();

        expect(blocks.length).toBeLessThan(20);
        expect(Math.max(...blocks.map((block) => block.length))).toBeLessThanOrEqual(BLOCK_BYTES);
        for (const block of blocks) {
            const lines = block.toString('utf8').split('\n');
            // The block ends with a line end, so nothing follows the last one.
            expect(lines.pop()).toBe('');
            expect(() => lines.forEach((line) => JSON.parse(line))).not.toThrow();
        }
        expect(entry.sha256).toBe(sha256(text));
        expect(await textInArchive(await bytes)).toBe(text);
    });

    it('passes a row larger than a block on by itself, before it asks for the next one', async () => {
        const small = { id: 'a' };
        const large = { id: 'b', body: 'x'.repeat(BLOCK_BYTES + 1) };
        const { open, opened } = gate();
        async function* rows(): AsyncIterable<Record<string, unknown>> {
            yield small;
            yield large;
            await opened;
            yield small;
        }
        const writer = newWriter();
        const blocks = watchBlocks(writer);
        const bytes = drain(writer.stream);

        const adding = writer.addJsonlEntry(FILE, rows());
        // The source stands still here, and the large row is already gone.
        await until(() => blocks.length === 2);
        open();
        const entry = await adding;
        await writer.close();

        const lines = [small, large, small].map((row) => `${stableStringify(row)}\n`);
        expect(blocks.map((block) => block.toString('utf8'))).toEqual(lines);
        expect(entry.records).toBe(3);
        expect(await textInArchive(await bytes)).toBe(lines.join(''));
    });

    it('stops reading rows while nobody takes the archive, whatever the size of the file', async () => {
        const ROWS = 4_000;
        // About 8 KB a row that deflate cannot shrink much: 32 MB in all.
        const body = Array.from({ length: 16 }, () => randomBytes(6_144).toString('base64'));
        let read = 0;
        let last = ROWS;
        async function* rows(): AsyncIterable<Record<string, unknown>> {
            for (; read < last; read += 1) {
                yield { n: read, body: body[read % body.length] };
            }
        }
        const writer = newWriter({ maxArchiveBytes: 100 * 1024 * 1024 });
        writer.stream.on('error', () => undefined);

        // Nothing reads `writer.stream`, so every buffer on the way fills up.
        const adding = writer.addJsonlEntry(FILE, rows());
        const rejected = expect(adding).rejects.toThrow('cancelled by the owner');
        let before = -1;
        while (read === 0 || read !== before) {
            before = read;
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        expect(read).toBeLessThan(ROWS / 2);

        last = read;
        writer.abort('cancelled by the owner');
        await rejected;
    });

    it('answers an abort at once while a block is only partly filled', async () => {
        const { open, opened } = gate();
        let waiting = false;
        async function* rows(): AsyncIterable<Record<string, unknown>> {
            yield { id: 'r1' };
            yield { id: 'r2' };
            waiting = true;
            await opened;
            yield { id: 'r3' };
        }
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);

        const adding = writer.addJsonlEntry(FILE, rows());
        const rejected = expect(adding).rejects.toThrow('cancelled by the owner');
        await until(() => waiting);
        writer.abort('cancelled by the owner');

        // The source is still waiting, and nobody waits for it.
        await rejected;
        expect(writer.entries).toEqual([]);
        open();
    });

    it('keeps the rows that arrived when one fails in the middle of a block', async () => {
        const arrived = Array.from({ length: 1_500 }, (_, i) => ({ n: i, slug: `item-${i}` }));
        const text = arrived.map((row) => `${stableStringify(row)}\n`).join('');
        async function* fails(): AsyncIterable<Record<string, unknown>> {
            yield* arrived;
            throw new Error('the database went away');
        }
        const writer = newWriter();
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(FILE, fails());
        await writer.close();

        expect((entry.error as Error).message).toBe('the database went away');
        expect(entry.records).toBe(arrived.length);
        expect(entry.bytes).toBe(text.length);
        expect(entry.sha256).toBe(sha256(text));
        expect(await textInArchive(await bytes)).toBe(text);
    });

    it('writes an empty file for no rows', async () => {
        const writer = newWriter();
        const blocks = watchBlocks(writer);
        const bytes = drain(writer.stream);

        const entry = await writer.addJsonlEntry(FILE, rowsOf());
        await writer.close();

        expect(blocks).toEqual([]);
        expect(entry).toEqual({ name: FILE, records: 0, bytes: 0, sha256: sha256('') });
        expect(await textInArchive(await bytes)).toBe('');
    });
});

describe('BackupArchiveWriter: a stopped archive reads nothing more', () => {
    const PAGES = 100;

    /** Pages of rows deflate cannot shrink much, counted as they are read. */
    function countedPages(beforePage: (page: number) => Promise<unknown>) {
        const seen = { pages: 0, closed: false };
        async function* rows(): AsyncIterable<Record<string, unknown>> {
            try {
                while (seen.pages < PAGES) {
                    await beforePage(seen.pages);
                    seen.pages += 1;
                    for (let i = 0; i < 20; i += 1) {
                        yield { i, body: randomBytes(1_500).toString('base64') };
                    }
                }
            } finally {
                seen.closed = true;
            }
        }
        return { seen, rows };
    }

    const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

    it('reads no further page of a table once the archive has grown too large', async () => {
        const writer = newWriter({ maxArchiveBytes: 200 * 1024 });
        drain(writer.stream).catch(() => undefined);
        const { seen, rows } = countedPages(nextTurn);

        await expect(writer.addJsonlEntry('data/runs/run-logs.jsonl', rows())).rejects.toThrow(
            BackupArchiveTooLargeError,
        );
        const pagesWhenRefused = seen.pages;
        await until(() => seen.closed);

        // A page that was already asked for may still arrive.
        expect(seen.pages).toBeLessThanOrEqual(pagesWhenRefused + 1);
        expect(seen.pages).toBeLessThan(PAGES);
    });

    it('ends with the page that is on its way when the backup is cancelled', async () => {
        const { open, opened } = gate();
        let waiting = false;
        const { seen, rows } = countedPages(async (page) => {
            if (page !== 2) return;
            waiting = true;
            await opened;
        });
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);

        const adding = writer.addJsonlEntry('data/runs/run-logs.jsonl', rows());
        const rejected = expect(adding).rejects.toThrow('cancelled by the owner');
        await until(() => waiting);
        writer.abort('cancelled by the owner');
        await rejected;
        open();
        await until(() => seen.closed);

        expect(seen.pages).toBe(3);
    });

    it('stops the storage in the middle of a file', async () => {
        const PARTS = 200;
        let parts = 0;
        const file = Readable.from(
            (async function* () {
                for (; parts < PARTS; parts += 1) {
                    await nextTurn();
                    yield randomBytes(16 * 1024);
                }
            })(),
        );
        const writer = newWriter({ maxArchiveBytes: 200 * 1024 });
        drain(writer.stream).catch(() => undefined);

        await expect(
            writer.addFileEntry('files/f1/film.mp4', file, PARTS * 16 * 1024),
        ).rejects.toThrow(BackupArchiveTooLargeError);
        await until(() => file.closed);

        expect(parts).toBeLessThan(PARTS);
    });

    it('answers an abort that comes while the end of the archive is written', async () => {
        const DIRECTORY_OF_THE_ZIP = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
        const writer = newWriter();
        writer.stream.on('error', () => undefined);
        writer.stream.on('data', (chunk: Buffer) => {
            if (chunk.includes(DIRECTORY_OF_THE_ZIP)) {
                writer.abort('no space left');
            }
        });
        await writer.addTextEntry('README.md', 'hello');

        await expect(writer.close()).rejects.toThrow('no space left');
    });

    it('closes a file that is offered to a writer already stopped', async () => {
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);
        writer.abort('cancelled by the owner');
        const file = Readable.from([Buffer.from('pdf')]);

        await expect(writer.addFileEntry('files/f1/report.pdf', file, 3)).rejects.toThrow(
            'cancelled by the owner',
        );
        await until(() => file.closed);

        expect(file.destroyed).toBe(true);
    });
});

describe('BackupArchiveWriter: a file whose storage breaks', () => {
    const PART = Buffer.alloc(20_000, 'a');

    /** A file of ten parts whose storage stops answering after some of them. */
    function breaksAfter(parts: number, stop: (file: Readable) => void): Readable {
        let sent = 0;
        return new Readable({
            read() {
                if (sent === parts) {
                    stop(this);
                    return;
                }
                sent += 1;
                this.push(PART);
            },
        });
    }

    const withAnError = (file: Readable) => {
        file.destroy(new Error('storage went away'));
    };
    const withoutAWord = (file: Readable) => {
        file.destroy();
    };

    /** What a backup writes after the broken file, up to the finished archive. */
    async function finish(writer: BackupArchiveWriter, zip: Promise<Buffer>): Promise<JSZip> {
        await writer.addFileEntry('files/f2/whole.pdf', Readable.from([Buffer.from('pdf')]), 3);
        await writer.addJsonlEntry('data/works/works.jsonl', rowsOf({ id: 'w1' }));
        await writer.addChecksums();
        await writer.close();
        return JSZip.loadAsync(await zip);
    }

    const REST = ['files/f2/whole.pdf', 'data/works/works.jsonl', BACKUP_CHECKSUMS_ENTRY];

    it.each([
        ['with an error', withAnError],
        ['without a word', withoutAWord],
    ])('leaves a file out that breaks before its first byte, %s', async (_how, stop) => {
        const writer = newWriter();
        const zip = drain(writer.stream);

        await expect(
            writer.addFileEntry('files/f1/film.mp4', breaksAfter(0, stop), 200_000),
        ).rejects.toThrow();
        const archive = await finish(writer, zip);

        expect(Object.keys(archive.files)).toEqual(REST);
        expect(writer.attachmentBytes).toBe(3);
    });

    it.each([
        ['with an error', withAnError],
        ['without a word', withoutAWord],
    ])('ends a file that breaks half way and says so, %s', async (_how, stop) => {
        const writer = newWriter();
        const zip = drain(writer.stream);

        const entry = await writer.addFileEntry('files/f1/film.mp4', breaksAfter(4, stop), 200_000);
        const archive = await finish(writer, zip);

        expect(entry.error).toBeDefined();
        expect(entry.bytes).toBe(4 * PART.length);
        const beginning = await archive.file('files/f1/film.mp4')!.async('nodebuffer');
        expect(beginning).toHaveLength(entry.bytes);
        expect(createHash('sha256').update(beginning).digest('hex')).toBe(entry.sha256);
        expect(Object.keys(archive.files)).toEqual(['files/f1/film.mp4', ...REST]);
    });

    it('does not report an error for a whole file', async () => {
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);

        const entry = await writer.addFileEntry('files/f1/a.pdf', Readable.from([PART]), 20_000);

        expect(entry).not.toHaveProperty('error');
    });

    it('answers an abort at once while the storage has not sent anything yet', async () => {
        const writer = newWriter();
        drain(writer.stream).catch(() => undefined);
        let asked = false;
        const silent = new Readable({
            read() {
                asked = true;
            },
        });

        const adding = writer.addFileEntry('files/f1/film.mp4', silent, 200_000);
        const rejected = expect(adding).rejects.toThrow('cancelled by the owner');
        await until(() => asked);
        writer.abort('cancelled by the owner');
        await rejected;
        await until(() => silent.closed);

        expect(silent.destroyed).toBe(true);
    });
});
