import { Injectable, Logger } from '@nestjs/common';
import TurndownService from 'turndown';
import type * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import Papa from 'papaparse';
// `mammoth` / `exceljs` / `pdf-parse` load lazily — see `lazy-office-libs.ts` for why.
import { loadExcelJs, loadMammoth, loadPdfParse } from '../utils/lazy-office-libs';
import type { DocumentPart } from './kb-readers/document-parts';
import { readEpubChapters } from './kb-readers/epub.reader';
import { readOpenDocument } from './kb-readers/open-document.reader';
import { readRtf } from './kb-readers/rtf.reader';
import { ZipFile } from './kb-readers/zip-file';

/**
 * EW-641 Phase 1B/c — in-process extractor that converts an uploaded
 * file's raw bytes to Markdown without going through the URL-based
 * `ContentExtractorFacadeService`.
 *
 * Rationale: the upload pipeline already has the bytes in memory after
 * the multipart parse, so the URL-based facade (which uses `axios.get`
 * to refetch the file) would add a self-referential HTTP round-trip
 * that breaks for non-public storage backends. This service operates
 * on the buffer directly.
 *
 * Spec: docs/specs/features/knowledge-base/spec.md §9.3 (extract phase).
 *
 * MIME routing as of EW-641 Phase 1B/c.4:
 *  - text/markdown, text/x-markdown, application/x-markdown, text/plain →
 *    passthrough (utf-8 decode + truncation cap)
 *  - text/html, application/xhtml+xml → Turndown-based HTML → Markdown
 *  - application/pdf → `pdf-parse`, text wrapped as a fenced Markdown body
 *  - application/vnd.openxmlformats-officedocument.wordprocessingml.document
 *    (DOCX) → `mammoth.convertToHtml` → Turndown
 *  - application/vnd.openxmlformats-officedocument.spreadsheetml.sheet (XLSX)
 *    + XLSM → `exceljs`, each sheet rendered as a Markdown table with the
 *    sheet name as an `## h2` heading
 *  - text/csv → `papaparse`, rendered as a single Markdown table
 *  - text/tab-separated-values + text/tsv → `papaparse` with `delimiter: '\t'`
 *  - application/vnd.openxmlformats-officedocument.presentationml.presentation
 *    (PPTX) → `jszip` unpack → regex-extract `<a:t>` text per slide →
 *    one `## Slide N` section per slide
 *  - OpenDocument text, spreadsheet and presentation (ODT / ODS / ODP) → one
 *    reader of our own over `content.xml`: headings, paragraphs and lists, a
 *    table per sheet, a section per slide
 *  - application/epub+zip → each chapter through the HTML route
 *  - RTF → its text, read by a small reader of our own
 *  - JSON, YAML and XML → the text itself in a fenced block
 *  - everything else → `null` (caller marks `extractionStatus='skipped'`
 *    with a "no extractor route" reason)
 *
 * Notion + URL ingestion arrive in follow-up commits — each needs its
 * own native Node library or extractor-plugin bridge. The routing
 * table below makes the additions one-line edits.
 */
@Injectable()
export class KnowledgeBaseBufferExtractorService {
    /**
     * Max bytes we'll inline into a KB document body. Matches the cap
     * used in `KnowledgeBaseService.bodyForTextMimeType` so behaviour is
     * symmetric across the two extraction paths. Spec §22 enforces a
     * 1 MiB body limit on KB documents.
     */
    private static readonly MAX_INLINE_BYTES = 1_048_576;
    private static readonly CUT_NOTE = '\n\n<!-- truncated: original exceeded 1 MiB -->';

    private static readonly TEXT_PASSTHROUGH = new Set([
        'text/markdown',
        'text/x-markdown',
        'application/x-markdown',
        'text/plain',
    ]);

    private static readonly HTML_MIMES = new Set(['text/html', 'application/xhtml+xml']);

    private static readonly PDF_MIMES = new Set(['application/pdf', 'application/x-pdf']);

    /**
     * MS Word OOXML format (`.docx`). The older binary `.doc` format
     * (application/msword) is intentionally NOT included — mammoth only
     * supports OOXML and silently produces garbage on legacy `.doc`
     * files. Operators uploading legacy `.doc` files see the standard
     * "no extractor route" skip + can convert and re-upload.
     */
    private static readonly DOCX_MIMES = new Set([
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);

    /**
     * Office spreadsheet OOXML — `.xlsx` and the macro-enabled `.xlsm`.
     * Legacy `.xls` (application/vnd.ms-excel) is intentionally NOT
     * included — exceljs does not read the legacy binary OLE format
     * (BIFF8) and would error out. Operators with `.xls` files should
     * convert + re-upload, same convention as legacy `.doc`.
     */
    private static readonly XLSX_MIMES = new Set([
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel.sheet.macroenabled.12',
    ]);

    /**
     * Comma- and tab-separated value files. `text/tsv` is non-standard
     * but in the wild — match it for tolerance. Both go through
     * papaparse; the TSV branch passes `delimiter: '\t'` explicitly.
     */
    private static readonly CSV_MIMES = new Set(['text/csv']);
    private static readonly TSV_MIMES = new Set(['text/tab-separated-values', 'text/tsv']);

    /**
     * PowerPoint OOXML format (`.pptx`). Legacy `.ppt` (BIFF binary,
     * `application/vnd.ms-powerpoint`) is intentionally excluded —
     * jszip can't read it, same convention as legacy `.doc`/`.xls`.
     */
    private static readonly PPTX_MIMES = new Set([
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ]);

    /** ODT, ODS and ODP keep their text in the same place and in the same elements. */
    private static readonly OPEN_DOCUMENT_MIMES = new Set([
        'application/vnd.oasis.opendocument.text',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.oasis.opendocument.presentation',
    ]);

    private static readonly EPUB_MIMES = new Set(['application/epub+zip']);

    private static readonly RTF_MIMES = new Set([
        'application/rtf',
        'application/x-rtf',
        'text/rtf',
        'text/richtext',
    ]);

    /** Files that are text already, by the name of their language in a fenced block. */
    private static readonly DATA_MIMES: ReadonlyMap<string, string> = new Map([
        ['application/json', 'json'],
        ['text/json', 'json'],
        ['application/yaml', 'yaml'],
        ['application/x-yaml', 'yaml'],
        ['text/yaml', 'yaml'],
        ['text/x-yaml', 'yaml'],
        ['text/vnd.yaml', 'yaml'],
        ['application/xml', 'xml'],
        ['text/xml', 'xml'],
    ]);

    /** Slide XML file path regex inside a PPTX zip. */
    private static readonly PPTX_SLIDE_PATH_RE = /^ppt\/slides\/slide(\d+)\.xml$/;

    /** Regex to extract `<a:t>...</a:t>` text nodes from slide XML. */
    private static readonly PPTX_TEXT_RE = /<a:t[^>]*>([^<]*)<\/a:t>/g;

    /**
     * Cap on slides processed per PPTX. Same spirit as `TABLE_ROW_CAP`
     * for spreadsheets: keep the resulting Markdown body under the
     * spec §22 1 MiB ceiling even for very large decks.
     */
    private static readonly PPTX_SLIDE_CAP = 1_000;

    /**
     * Row cap mirrors `items-generator`'s `PARSER_HARD_ROW_CAP` so
     * Knowledge Base uploads don't have a different ceiling from item
     * imports. Past this, the Markdown body would blow past the spec
     * §22 1 MiB cap anyway.
     */
    private static readonly TABLE_ROW_CAP = 10_000;

    private readonly logger = new Logger(KnowledgeBaseBufferExtractorService.name);
    private readonly turndown: TurndownService;

    constructor() {
        // Match the local-content-extractor plugin's Turndown config so
        // HTML uploaded into the KB renders to the same Markdown style
        // the website-fetch path produces.
        this.turndown = new TurndownService({
            headingStyle: 'atx',
            codeBlockStyle: 'fenced',
        });
        this.turndown.addRule('codeBlock', {
            filter: ['pre'],
            replacement: (content, node) => {
                const code = (
                    node as unknown as {
                        querySelector?: (sel: string) => { className?: string } | null;
                    }
                ).querySelector?.('code');
                const language = code?.className?.match(/language-(\w+)/)?.[1] ?? '';
                return `\n\`\`\`${language}\n${content.trim()}\n\`\`\`\n`;
            },
        });
    }

    /**
     * Returns the extracted Markdown body, or `null` if the MIME type
     * has no extractor route in this build. Callers (currently
     * `KnowledgeBaseService.extractAndMaterialize`) translate `null`
     * into `extractionStatus='skipped'` with an explicit reason.
     *
     * Never throws for unsupported MIME types — only throws when an
     * extractor was selected but failed mid-extraction.
     */
    async extract(
        buffer: Buffer,
        mimeType: string,
    ): Promise<{ markdown: string; via: string } | null> {
        const normalized = this.normalizeMime(mimeType);

        if (KnowledgeBaseBufferExtractorService.TEXT_PASSTHROUGH.has(normalized)) {
            return { markdown: this.decodeText(buffer), via: 'text-passthrough' };
        }

        if (KnowledgeBaseBufferExtractorService.HTML_MIMES.has(normalized)) {
            return { markdown: this.extractHtml(buffer), via: 'html-turndown' };
        }

        if (KnowledgeBaseBufferExtractorService.PDF_MIMES.has(normalized)) {
            return { markdown: await this.extractPdf(buffer), via: 'pdf-parse' };
        }

        if (KnowledgeBaseBufferExtractorService.DOCX_MIMES.has(normalized)) {
            return { markdown: await this.extractDocx(buffer), via: 'docx-mammoth' };
        }

        if (KnowledgeBaseBufferExtractorService.XLSX_MIMES.has(normalized)) {
            return { markdown: await this.extractXlsx(buffer), via: 'xlsx-exceljs' };
        }

        if (KnowledgeBaseBufferExtractorService.CSV_MIMES.has(normalized)) {
            return { markdown: this.extractDelimitedText(buffer, ','), via: 'csv-papaparse' };
        }

        if (KnowledgeBaseBufferExtractorService.TSV_MIMES.has(normalized)) {
            return { markdown: this.extractDelimitedText(buffer, '\t'), via: 'tsv-papaparse' };
        }

        if (KnowledgeBaseBufferExtractorService.PPTX_MIMES.has(normalized)) {
            return { markdown: await this.extractPptx(buffer), via: 'pptx-jszip' };
        }

        if (KnowledgeBaseBufferExtractorService.OPEN_DOCUMENT_MIMES.has(normalized)) {
            return { markdown: await this.extractOpenDocument(buffer), via: 'open-document' };
        }

        if (KnowledgeBaseBufferExtractorService.EPUB_MIMES.has(normalized)) {
            return { markdown: await this.extractEpub(buffer), via: 'epub-turndown' };
        }

        if (KnowledgeBaseBufferExtractorService.RTF_MIMES.has(normalized)) {
            return { markdown: this.extractRtf(buffer), via: 'rtf' };
        }

        const language = KnowledgeBaseBufferExtractorService.DATA_MIMES.get(normalized);
        if (language) {
            return { markdown: this.extractData(buffer, language), via: `${language}-fenced` };
        }

        this.logger.debug(
            `KB buffer extractor: no route for ${mimeType} (normalized=${normalized})`,
        );
        return null;
    }

    /**
     * Public surface for callers that want to decide branching without
     * round-tripping through `extract()`. Used by tests + future code
     * (e.g. classifying an upload to skip the bytes-load when the route
     * doesn't exist).
     */
    supports(mimeType: string): boolean {
        const normalized = this.normalizeMime(mimeType);
        return (
            KnowledgeBaseBufferExtractorService.TEXT_PASSTHROUGH.has(normalized) ||
            KnowledgeBaseBufferExtractorService.HTML_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.PDF_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.DOCX_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.XLSX_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.CSV_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.TSV_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.PPTX_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.OPEN_DOCUMENT_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.EPUB_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.RTF_MIMES.has(normalized) ||
            KnowledgeBaseBufferExtractorService.DATA_MIMES.has(normalized)
        );
    }

    private normalizeMime(mimeType: string): string {
        return mimeType.split(';')[0].trim().toLowerCase();
    }

    private decodeText(buffer: Buffer): string {
        if (buffer.length <= KnowledgeBaseBufferExtractorService.MAX_INLINE_BYTES) {
            return buffer.toString('utf-8');
        }
        return (
            buffer
                .slice(0, KnowledgeBaseBufferExtractorService.MAX_INLINE_BYTES)
                .toString('utf-8') + KnowledgeBaseBufferExtractorService.CUT_NOTE
        );
    }

    private extractHtml(buffer: Buffer): string {
        const html = this.decodeText(buffer);
        try {
            const markdown = this.turndown.turndown(html).trim();
            const isCut = buffer.length > KnowledgeBaseBufferExtractorService.MAX_INLINE_BYTES;
            if (!isCut) return markdown;
            // Turndown drops the note `decodeText` left, because it is an HTML comment.
            return `${markdown}${KnowledgeBaseBufferExtractorService.CUT_NOTE}`;
        } catch (error) {
            // Turndown can throw on degenerate input (e.g. literal '<' in
            // pre blocks with mismatched closing tags). Re-throw with a
            // clearer label so the activity-log row + upload error column
            // surface what failed.
            throw new Error(`KB HTML→Markdown extraction failed: ${(error as Error).message}`);
        }
    }

    private async extractPdf(buffer: Buffer): Promise<string> {
        let result: { text: string };
        let parser: { destroy(): Promise<void> } | undefined;
        try {
            const { PDFParse } = await loadPdfParse();
            const pdf = new PDFParse({ data: buffer });
            parser = pdf;
            // `pageJoiner: ''` keeps the v1 output: no "-- 1 of N --" page markers.
            result = await pdf.getText({ pageJoiner: '' });
        } catch (error) {
            throw new Error(`KB PDF extraction failed: ${(error as Error).message}`);
        } finally {
            await parser?.destroy();
        }
        const text = (result.text ?? '').trim();
        if (!text) {
            // Image-only PDF / unparseable structure. Returning an empty
            // body would produce a useless KB doc; surface as a hard
            // error so the caller marks the upload failed and the
            // operator either retries with a text PDF or waits for the
            // OCR path (Phase 3, spec §9.3 image-extraction note).
            throw new Error(
                'KB PDF extraction produced no text — likely an image-only PDF; OCR is Phase 3',
            );
        }
        return this.capInlineBody(text);
    }

    private async extractDocx(buffer: Buffer): Promise<string> {
        // Mammoth's typed surface exposes `convertToHtml` but not the
        // (runtime-available) `convertToMarkdown`. Going HTML → Turndown
        // gives us the same destination via the typed path and reuses
        // the Turndown configuration already set up for HTML uploads.
        let result: { value: string };
        try {
            const mammoth = await loadMammoth();
            result = await mammoth.convertToHtml({ buffer });
        } catch (error) {
            throw new Error(`KB DOCX extraction failed: ${(error as Error).message}`);
        }
        const html = (result.value ?? '').trim();
        if (!html) {
            throw new Error('KB DOCX extraction produced empty HTML');
        }
        let markdown: string;
        try {
            markdown = this.turndown.turndown(html).trim();
        } catch (error) {
            throw new Error(`KB DOCX HTML→Markdown conversion failed: ${(error as Error).message}`);
        }
        if (!markdown) {
            throw new Error('KB DOCX extraction produced empty Markdown after Turndown pass');
        }
        return this.capInlineBody(markdown);
    }

    private async extractXlsx(buffer: Buffer): Promise<string> {
        const { Workbook } = await loadExcelJs();
        const workbook = new Workbook();
        try {
            await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
        } catch (error) {
            throw new Error(`KB XLSX extraction failed: ${(error as Error).message}`);
        }
        if (workbook.worksheets.length === 0) {
            throw new Error('KB XLSX extraction found no worksheets');
        }

        const sections: string[] = [];
        for (const sheet of workbook.worksheets) {
            // Security: sheet name is attacker-controlled and used as a
            // Markdown `##` heading below — strip heading/fence chars so a
            // crafted name can't inject a heading or `</kb>` boundary.
            const sheetName = this.sanitizeHeadingText(sheet.name ?? '') || `Sheet ${sheet.id}`;
            const [headers, ...body] = this.filledExcelRows(sheet);
            if (!headers) {
                // Empty sheet — record the heading so the doc still
                // reflects the workbook structure, then move on.
                sections.push(`## ${sheetName}\n\n_(empty sheet)_`);
                continue;
            }

            const rows = body.slice(0, KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP);
            const truncationNote =
                body.length > KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP
                    ? `\n\n_(truncated at ${KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP} of ${body.length} rows)_`
                    : '';

            sections.push(
                `## ${sheetName}\n\n${this.renderMarkdownTable(headers, rows)}${truncationNote}`,
            );
        }

        const markdown = sections.join('\n\n').trim();
        if (!markdown) {
            throw new Error('KB XLSX extraction produced empty Markdown');
        }
        return this.capInlineBody(markdown);
    }

    /** The rows that hold something, each value at the position of its column. */
    private filledExcelRows(sheet: ExcelJS.Worksheet): string[][] {
        const rows: string[][] = [];
        sheet.eachRow({ includeEmpty: false }, (row) => {
            const cells: string[] = [];
            row.eachCell({ includeEmpty: false }, (cell, column) => {
                const value = this.formatExcelCellValue(cell.value);
                if (value.length > 0) cells[column - 1] = value;
            });
            if (cells.length > 0) rows.push(cells);
        });
        return rows;
    }

    private extractDelimitedText(buffer: Buffer, delimiter: ',' | '\t'): string {
        const text = this.decodeText(buffer);
        let parsed: Papa.ParseResult<string[]>;
        try {
            parsed = Papa.parse<string[]>(text, {
                delimiter,
                skipEmptyLines: 'greedy',
            });
        } catch (error) {
            throw new Error(`KB delimited-text extraction failed: ${(error as Error).message}`);
        }
        // Papaparse surfaces non-fatal parse errors on every malformed
        // quote; tolerate them (data still makes it through) but fail
        // fast on a totally empty result.
        const rows = parsed.data.filter((r) => Array.isArray(r) && r.some((c) => c?.length > 0));
        if (rows.length === 0) {
            throw new Error('KB delimited-text extraction produced no rows');
        }

        const [header, ...body] = rows;
        const truncated = body.slice(0, KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP);
        const truncationNote =
            body.length > KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP
                ? `\n\n_(truncated at ${KnowledgeBaseBufferExtractorService.TABLE_ROW_CAP} of ${body.length} rows)_`
                : '';

        const markdown = `${this.renderMarkdownTable(header, truncated)}${truncationNote}`;
        return this.capInlineBody(markdown);
    }

    /**
     * Extract slide text from a `.pptx` deck.
     *
     * PPTX files are zipped OOXML: each slide lives at
     * `ppt/slides/slideN.xml`, with the visible text inside `<a:t>`
     * elements (the `a:` prefix is the DrawingML namespace). We avoid
     * pulling in an XML parser dependency — a regex over `<a:t>...</a:t>`
     * is sufficient because the contents are XML-escaped plain text by
     * design (no nested tags). HTML entities (`&amp;`, `&lt;`, etc.)
     * are decoded back so the resulting Markdown reads naturally.
     */
    private async extractPptx(buffer: Buffer): Promise<string> {
        let zip: JSZip;
        try {
            zip = await JSZip.loadAsync(buffer);
        } catch (error) {
            throw new Error(`KB PPTX extraction failed: ${(error as Error).message}`);
        }

        // Collect slide entries with their numeric index for stable ordering.
        const slides: Array<{ index: number; entry: JSZip.JSZipObject }> = [];
        zip.forEach((path, entry) => {
            if (entry.dir) {
                return;
            }
            const match = KnowledgeBaseBufferExtractorService.PPTX_SLIDE_PATH_RE.exec(path);
            if (match) {
                slides.push({ index: Number(match[1]), entry });
            }
        });

        if (slides.length === 0) {
            throw new Error('KB PPTX extraction found no slides');
        }

        slides.sort((a, b) => a.index - b.index);
        const capped = slides.slice(0, KnowledgeBaseBufferExtractorService.PPTX_SLIDE_CAP);

        const sections: string[] = [];
        for (const { index, entry } of capped) {
            let xml: string;
            try {
                xml = await entry.async('string');
            } catch (error) {
                throw new Error(`KB PPTX slide ${index} read failed: ${(error as Error).message}`);
            }
            const texts: string[] = [];
            // Reset lastIndex on the shared static regex before each use —
            // /g regexes preserve state across calls and would skip matches
            // otherwise.
            KnowledgeBaseBufferExtractorService.PPTX_TEXT_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = KnowledgeBaseBufferExtractorService.PPTX_TEXT_RE.exec(xml)) !== null) {
                // Security: slide text is attacker-controlled; XML-entity
                // decoding can reconstruct a literal `</kb>` fence (from
                // `&lt;/kb&gt;`). Neutralize the fence/control tokens before
                // it enters the body. See `neutralizeBodyText`.
                const decoded = this.neutralizeBodyText(this.decodeXmlEntities(m[1]));
                if (decoded.length > 0) {
                    texts.push(decoded);
                }
            }
            const body = texts.join(' ').trim();
            sections.push(`## Slide ${index}\n\n${body || '_(no text)_'}`);
        }

        const truncationNote =
            slides.length > KnowledgeBaseBufferExtractorService.PPTX_SLIDE_CAP
                ? `\n\n_(truncated at ${KnowledgeBaseBufferExtractorService.PPTX_SLIDE_CAP} of ${slides.length} slides)_`
                : '';

        const markdown = `${sections.join('\n\n')}${truncationNote}`.trim();
        if (!markdown) {
            throw new Error('KB PPTX extraction produced empty Markdown');
        }
        return this.capInlineBody(markdown);
    }

    private async extractOpenDocument(buffer: Buffer): Promise<string> {
        let parts: DocumentPart[];
        try {
            const zip = await ZipFile.open(buffer);
            const manifest = (await zip.text('META-INF/manifest.xml')) ?? '';
            if (manifest.includes('encryption-data')) {
                throw new Error('the file is protected with a password');
            }
            parts = readOpenDocument((await zip.text('content.xml')) ?? '');
        } catch (error) {
            throw new Error(`KB OpenDocument extraction failed: ${(error as Error).message}`);
        }
        if (parts.length === 0) throw new Error('KB OpenDocument extraction found no text');
        return this.capInlineBody(this.renderParts(parts));
    }

    private async extractEpub(buffer: Buffer): Promise<string> {
        const { MAX_INLINE_BYTES } = KnowledgeBaseBufferExtractorService;
        const chapters: string[] = [];
        let length = 0;
        try {
            const zip = await ZipFile.open(buffer);
            for await (const html of readEpubChapters(zip)) {
                const chapter = this.turndown.turndown(html.slice(0, MAX_INLINE_BYTES)).trim();
                if (chapter) chapters.push(chapter);
                length += chapter.length;
                if (length > MAX_INLINE_BYTES) break;
            }
        } catch (error) {
            throw new Error(`KB EPUB extraction failed: ${(error as Error).message}`);
        }
        if (chapters.length === 0) throw new Error('KB EPUB extraction found no text');
        return this.capInlineBody(this.neutralizeBodyText(chapters.join('\n\n')));
    }

    private extractRtf(buffer: Buffer): string {
        let text: string;
        try {
            text = readRtf(buffer);
        } catch (error) {
            throw new Error(`KB RTF extraction failed: ${(error as Error).message}`);
        }
        if (!text) throw new Error('KB RTF extraction found no text');
        return this.capInlineBody(this.neutralizeBodyText(text));
    }

    /** The fence is longer than any in the file, so the file can't close it. */
    private extractData(buffer: Buffer, language: string): string {
        const { MAX_INLINE_BYTES } = KnowledgeBaseBufferExtractorService;
        const isUtf16 = buffer.length > 1 && buffer[0] === 0xff && buffer[1] === 0xfe;
        const decoder = new TextDecoder(isUtf16 ? 'utf-16le' : 'utf-8');
        const text = decoder.decode(buffer.subarray(0, MAX_INLINE_BYTES)).trim();
        if (!text) throw new Error('KB data extraction found an empty file');
        if (text.includes('\0')) throw new Error('KB data extraction found no text in the file');

        const runs: string[] = text.match(/`{3,}/g) ?? [];
        const longest = runs.reduce((most, run) => Math.max(most, run.length), 2);
        const fence = '`'.repeat(longest + 1);
        const body = `${fence}${language}\n${this.neutralizeBodyText(text)}\n${fence}`;
        if (buffer.length <= MAX_INLINE_BYTES) return body;
        return `${body}\n\n<!-- truncated: original exceeded 1 MiB -->`;
    }

    private renderParts(parts: readonly DocumentPart[]): string {
        let markdown = '';
        let last: DocumentPart['kind'] | null = null;
        for (const part of parts) {
            const isSameList = part.kind === 'item' && last === 'item';
            markdown += isSameList ? '\n' : '\n\n';
            markdown += this.renderPart(part);
            last = part.kind;
        }
        return this.neutralizeBodyText(markdown.trim());
    }

    private renderPart(part: DocumentPart): string {
        switch (part.kind) {
            case 'heading':
                return `${'#'.repeat(Math.min(part.level, 6))} ${this.sanitizeHeadingText(part.text)}`;
            case 'item':
                return `${'  '.repeat(part.depth - 1)}- ${part.text.replace(/\s+/g, ' ')}`;
            case 'table':
                return this.renderPartTable(part.rows, part.rowCount);
            default:
                return part.text;
        }
    }

    private renderPartTable(rows: readonly string[][], rowCount: number): string {
        const [header, ...body] = rows;
        const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
        const headers = Array.from({ length: width }, (_, column) => header[column] ?? '');
        const table = this.renderMarkdownTable(headers, body);
        if (rowCount <= rows.length) return table;
        return `${table}\n\n_(truncated at ${rows.length} of ${rowCount} rows)_`;
    }

    /**
     * Decode the five XML predefined entities. PPTX slide XML only uses
     * these — the file format does not permit arbitrary HTML entities —
     * so a tiny lookup beats pulling in an entity-decoder dependency.
     */
    private decodeXmlEntities(value: string): string {
        return value
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, '&');
    }

    /**
     * Security (prompt-injection hardening, defense-in-depth): the
     * extracted body becomes the KB document body, which is later wrapped
     * verbatim inside the `<kb>...</kb>` trusted-region block that the LLM
     * is told marks the knowledge base (see `kb-prompt-formatter.ts`'s
     * `neutralizeKbField`). `formatKbContext` already defuses these tokens
     * at the injection boundary, but the body is attacker-controlled file
     * content that is also persisted and surfaced in other contexts (git
     * mirror, workbench doc page), so we neutralize the forgeable
     * `</kb>`/`<kb>` fence and chat-template control markers at the
     * extraction layer too. Newlines/whitespace are preserved because the
     * body is multi-line Markdown — only the forgeable tokens are broken
     * (a zero-width space keeps the text human-readable). Mirrors the
     * formatter's transform so the two layers stay consistent.
     */
    private neutralizeBodyText(value: string): string {
        return value
            .replace(/<\/?kb>/gi, (token) => `${token[0]}​${token.slice(1)}`)
            .replace(/\[INST\]|\[\/INST\]|<\|im_start\|>|<\|im_end\|>|<\|system\|>/gi, '');
    }

    /**
     * Security: attacker-controlled strings (e.g. an XLSX sheet name) are
     * interpolated as Markdown `##` headings. Collapse newlines and strip
     * the `#`/`<`/`>` characters so a crafted name cannot inject an extra
     * heading line or smuggle the `</kb>` fence into the body. Legitimate
     * sheet names (Excel disallows `\\ / ? * [ ]` and never contains
     * newlines) are unaffected.
     */
    private sanitizeHeadingText(value: string): string {
        return value
            .replace(/[\r\n#<>]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /**
     * Render a header row + N body rows as a GitHub-flavored Markdown
     * table. Pipes and newlines in cells are escaped so the table
     * structure stays intact. The first row is not always the widest one:
     * a price list often starts with a title in the first cell.
     */
    private renderMarkdownTable(headers: string[], rows: string[][]): string {
        const width = rows.reduce((widest, row) => Math.max(widest, row.length), headers.length);
        const safeHeaders = this.tableCells(headers, width);
        const lines: string[] = [];
        lines.push(`| ${safeHeaders.join(' | ')} |`);
        lines.push(`| ${safeHeaders.map(() => '---').join(' | ')} |`);
        for (const row of rows) {
            // Not filled up to `width`: one wide row must not multiply the size of all others.
            const cells = this.tableCells(row, Math.max(headers.length, row.length));
            lines.push(`| ${cells.join(' | ')} |`);
        }
        return lines.join('\n');
    }

    private tableCells(row: string[], width: number): string[] {
        return Array.from({ length: width }, (_, i) => this.escapeTableCell(row[i] ?? ''));
    }

    private escapeTableCell(value: string): string {
        // Backslashes first: a cell ending in `\` would otherwise escape the
        // `\|` added after it and open a new column.
        return value.replace(/\r?\n/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').trim();
    }

    /**
     * exceljs cell values are a union including string, number, boolean,
     * Date, formula objects (`{ formula, result }`), rich-text objects
     * (`{ richText: [...] }`), and hyperlinks (`{ text, hyperlink }`).
     * Reduce everything to a plain string so the Markdown table renders
     * predictably. Mirrors the spirit of `unwrapExcelCell` from
     * items-generator but is local + Markdown-friendly.
     */
    private formatExcelCellValue(value: ExcelJS.CellValue): string {
        if (value === null || value === undefined) {
            return '';
        }
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            return String(value);
        }
        if (value instanceof Date) {
            return value.toISOString();
        }
        if (typeof value === 'object') {
            // The exceljs union doesn't overlap with `Record<string, unknown>`
            // structurally, so cast through `unknown` to satisfy the
            // `--strict` compiler while keeping the runtime shape probe.
            const obj = value as unknown as Record<string, unknown>;
            if (typeof obj.text === 'string') return obj.text;
            if (Array.isArray(obj.richText)) {
                return obj.richText
                    .map((seg) =>
                        seg && typeof seg === 'object' && 'text' in seg
                            ? String((seg as { text: unknown }).text ?? '')
                            : '',
                    )
                    .join('');
            }
            if ('result' in obj) {
                const r = obj.result;
                if (r === null || r === undefined) return '';
                if (typeof r === 'object') return JSON.stringify(r);
                return String(r);
            }
            if (typeof obj.hyperlink === 'string' && typeof obj.text === 'string') {
                return `[${obj.text}](${obj.hyperlink})`;
            }
        }
        return String(value);
    }

    /**
     * Apply the same 1 MiB cap used for text passthrough so a
     * 500-page PDF doesn't blow past the spec §22 inline-body limit.
     */
    private capInlineBody(text: string): string {
        const bytes = Buffer.byteLength(text, 'utf-8');
        if (bytes <= KnowledgeBaseBufferExtractorService.MAX_INLINE_BYTES) {
            return text;
        }
        // Cheap conservative trim — utf-8 chars can be up to 4 bytes, so
        // slice at MAX/4 chars to be safe + add the marker.
        return (
            text.slice(0, KnowledgeBaseBufferExtractorService.MAX_INLINE_BYTES / 4) +
            '\n\n<!-- truncated: extracted body exceeded 1 MiB -->'
        );
    }
}
