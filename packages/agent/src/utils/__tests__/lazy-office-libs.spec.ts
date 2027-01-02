import type { EventEmitter } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { loadExcelJs, loadMammoth, loadPdfParse } from '../lazy-office-libs';

/**
 * `exceljs` and `mammoth` must stay off every import-time path of this
 * package. Both load `bluebird`, whose module init reads `new Error().stack`;
 * inside a Trigger.dev worker that read makes `source-map-support` parse the
 * ~19 MB source map of the bundle's largest chunk synchronously, which pushed
 * the deploy indexer past its fixed 20 s budget ("Failed to index deployment
 * ... Worker timed out") and slowed every worker cold start by seconds.
 * `pdf-parse` stays off them too: its pdfjs needs the native `@napi-rs/canvas`
 * at module init, which the internal CLI bundle does not ship.
 */
describe('lazy-office-libs', () => {
    /**
     * The files of a zip, and its directory only once `filesRead` settles. The streaming reader of exceljs loses the
     * last file, the list of sheets, when the end of the zip arrives together with it.
     */
    async function* filesThenDirectory(zip: Buffer, filesRead: Promise<void>) {
        const directoryStart = zip.readUInt32LE(zip.length - 6);
        yield zip.subarray(0, directoryStart);
        await filesRead;
        yield zip.subarray(directoryStart);
    }

    it('loads exceljs on demand and hands back a usable Workbook', async () => {
        const { Workbook } = await loadExcelJs();
        const workbook = new Workbook();
        workbook.addWorksheet('Items').addRow(['a', 'b']);
        const buffer = await workbook.xlsx.writeBuffer();
        expect(buffer.byteLength).toBeGreaterThan(0);
    });

    // The only part of exceljs that runs on `unzipper`, which the root `exceljs>unzipper` override moves to a newer line.
    it('reads a workbook with the exceljs streaming reader', async () => {
        const { Workbook, stream } = await loadExcelJs();
        const workbook = new Workbook();
        workbook.addWorksheet('Items').addRows([
            ['first', 1],
            ['second', 2],
        ]);
        const written = Buffer.from(await workbook.xlsx.writeBuffer());

        let reachSheetList: () => void = () => undefined;
        const sheetListReached = new Promise<void>((resolve) => {
            reachSheetList = resolve;
        });
        const reader = new stream.xlsx.WorkbookReader(
            Readable.from(filesThenDirectory(written, sheetListReached)),
            { entries: 'emit' },
        );
        (reader as unknown as EventEmitter).on('entry', (entry: { type: string }) => {
            if (entry.type === 'workbook') reachSheetList();
        });

        const names: unknown[] = [];
        for await (const worksheet of reader) {
            for await (const row of worksheet) {
                names.push(row.getCell(1).value);
            }
        }

        expect(names).toEqual(['first', 'second']);
    });

    it('loads mammoth on demand and exposes convertToHtml', async () => {
        const mammoth = await loadMammoth();
        expect(typeof mammoth.convertToHtml).toBe('function');
    });

    it('loads pdf-parse on demand and exposes the PDFParse class', async () => {
        const { PDFParse } = await loadPdfParse();
        expect(typeof PDFParse).toBe('function');
    });

    it('caches each module after the first load', async () => {
        const [firstExcel, secondExcel] = await Promise.all([loadExcelJs(), loadExcelJs()]);
        expect(secondExcel).toBe(firstExcel);
        expect(await loadMammoth()).toBe(await loadMammoth());
        expect(await loadPdfParse()).toBe(await loadPdfParse());
    });

    it('no source file imports exceljs, mammoth, bluebird or pdf-parse eagerly', () => {
        const srcRoot = join(__dirname, '..', '..');
        const eager =
            /^\s*import\s+(?!type\b)[^;]*?\bfrom\s+['"](exceljs|mammoth|bluebird|unzipper|pdf-parse)['"]|require\(\s*['"](exceljs|mammoth|bluebird|unzipper|pdf-parse)['"]\s*\)/m;
        const offenders: string[] = [];
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const path = join(dir, entry.name);
                if (entry.isDirectory()) {
                    if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(path);
                    continue;
                }
                if (!entry.name.endsWith('.ts') || /\.(spec|test)\.ts$/.test(entry.name)) continue;
                if (eager.test(readFileSync(path, 'utf8'))) {
                    offenders.push(relative(srcRoot, path).split(sep).join('/'));
                }
            }
        };
        walk(srcRoot);
        expect(offenders).toEqual([]);
    });
});
