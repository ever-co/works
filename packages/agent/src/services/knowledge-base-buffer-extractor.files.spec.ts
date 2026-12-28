import JSZip from 'jszip';
import { KnowledgeBaseBufferExtractorService } from './knowledge-base-buffer-extractor.service';
import { ZipFile } from './kb-readers/zip-file';

const ODT = 'application/vnd.oasis.opendocument.text';
const ODS = 'application/vnd.oasis.opendocument.spreadsheet';
const ODP = 'application/vnd.oasis.opendocument.presentation';
const EPUB = 'application/epub+zip';

function zipOf(files: Record<string, string>): Promise<Buffer> {
    const zip = new JSZip();
    for (const [name, text] of Object.entries(files)) zip.file(name, text);
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function openDocument(body: string): Promise<Buffer> {
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content><office:body>${body}</office:body></office:document-content>`;
    return zipOf({ 'content.xml': content });
}

describe('KnowledgeBaseBufferExtractorService: files of free office programs, books and data', () => {
    const service = new KnowledgeBaseBufferExtractorService();

    async function read(buffer: Buffer, type: string): Promise<string> {
        const result = await service.extract(buffer, type);
        return result?.markdown ?? '';
    }

    describe('OpenDocument', () => {
        it('reads headings, paragraphs, lists and tables of a text document', async () => {
            const file = await openDocument(`<office:text>
                <text:tracked-changes><text:p>Deleted last week</text:p></text:tracked-changes>
                <text:h text:outline-level="2">Opening &amp; closing</text:h>
                <text:p>We open at <text:span>nine</text:span>.<text:line-break/>Bring<text:s text:c="2"/>keys.</text:p>
                <text:list><text:list-item><text:p>Lights</text:p>
                    <text:list><text:list-item><text:p>Kitchen</text:p></text:list-item></text:list>
                </text:list-item><text:list-item><text:p>Alarm</text:p></text:list-item></text:list>
                <table:table><table:table-row>
                    <table:table-cell><text:p>Day</text:p></table:table-cell>
                    <table:table-cell><text:p>Who | when</text:p></table:table-cell>
                </table:table-row></table:table>
                <text:p>See <office:annotation><text:p>Really?</text:p></office:annotation>you.</text:p>
            </office:text>`);

            await expect(read(file, ODT)).resolves.toBe(
                [
                    '## Opening & closing',
                    'We open at nine.\nBring keys.',
                    '- Lights\n  - Kitchen\n- Alarm',
                    '| Day | Who \\| when |\n| --- | --- |',
                    'See you.',
                ].join('\n\n'),
            );
        });

        it('makes one table per sheet, without the empty cells up to its edge', async () => {
            const cell = (text: string, times = 1) =>
                `<table:table-cell table:number-columns-repeated="${times}"><text:p>${text}</text:p></table:table-cell>`;
            const rest = '<table:table-cell table:number-columns-repeated="16380"/>';
            const file = await openDocument(`<office:spreadsheet>
                <table:table table:name="Prices # 2027">
                    <table:table-row>${cell('Coffee')}${cell('Price')}${rest}</table:table-row>
                    <table:table-row>${cell('Espresso')}<table:table-cell/>${cell('2.40', 2)}${rest}</table:table-row>
                    <table:table-row table:number-rows-repeated="1048574">${rest}</table:table-row>
                </table:table>
                <table:table table:name="Many"><table:table-row table:number-rows-repeated="12000">${cell('x')}</table:table-row></table:table>
            </office:spreadsheet>`);

            const markdown = await read(file, ODS);

            expect(markdown).toContain(
                [
                    '## Prices 2027\n',
                    '| Coffee | Price |  |  |',
                    '| --- | --- | --- | --- |',
                    '| Espresso |  | 2.40 | 2.40 |\n',
                    '## Many',
                ].join('\n'),
            );
            expect(markdown).toContain('_(truncated at 10000 of 12000 rows)_');
        });

        it('makes one section per slide, without the notes of the speaker', async () => {
            const slide = (text: string) =>
                `<draw:page><draw:frame><draw:text-box><text:p>${text}</text:p></draw:text-box></draw:frame>
                <presentation:notes><text:p>Smile</text:p></presentation:notes></draw:page>`;
            const file = await openDocument(
                `<office:presentation>${slide('Welcome')}${slide('Thanks')}</office:presentation>`,
            );

            await expect(read(file, ODP)).resolves.toBe(
                '## Slide 1\n\nWelcome\n\n## Slide 2\n\nThanks',
            );
        });

        it('reads no entity that the file declares itself', async () => {
            const content = `<!DOCTYPE a [<!ENTITY secret SYSTEM "file:///etc/passwd">]>
                <office:text><text:p>&secret; stays</text:p></office:text>`;
            const file = await zipOf({ 'content.xml': content });

            await expect(read(file, ODT)).resolves.toBe('&secret; stays');
        });

        it('says so when the file is protected, empty or broken', async () => {
            const encrypted = { 'META-INF/manifest.xml': '<manifest:encryption-data/>' };
            await expect(read(await zipOf(encrypted), ODT)).rejects.toThrow('password');
            await expect(read(await openDocument(''), ODT)).rejects.toThrow('found no text');
            await expect(read(Buffer.from('no zip'), ODT)).rejects.toThrow('OpenDocument');
        });
    });

    it('reads the chapters of a book in reading order', async () => {
        const file = await zipOf({
            'META-INF/container.xml':
                '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
            'OEBPS/book.opf': `<opf:package><opf:manifest>
                <opf:item id="b" href="text/b%20last.xhtml" media-type="application/xhtml+xml"/>
                <opf:item id="a" href="text/a.xhtml#top" media-type="application/xhtml+xml"/>
                <opf:item id="p" href="cover.png" media-type="image/png"/>
                </opf:manifest><opf:spine><opf:itemref idref="p"/><opf:itemref idref="a"/><opf:itemref idref="b"/></opf:spine></opf:package>`,
            'OEBPS/text/a.xhtml':
                '<html><head><title>Hidden</title></head><body><style>p {}</style><h1>One</h1><p>First.</p></body></html>',
            'OEBPS/text/b last.xhtml': '<html><body><h1>Two</h1><p>Last.</p></body></html>',
        });

        await expect(read(file, EPUB)).resolves.toBe('# One\n\nFirst.\n\n# Two\n\nLast.');
        await expect(read(await zipOf({ 'a.txt': 'a' }), EPUB)).rejects.toThrow('no book');
    });

    it('reads the text of an RTF file in its own code page', async () => {
        const rtf = String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl{\f0 Arial;}}{\*\generator Office;}
{\info{\title Hidden}}\f0\b \'cf\'f0\'e8\'e2\'e5\'f2\b0 , \u8364? 5 \{net\}\par
{\pict\bin4 }\{x}Second\tab line\par}`;

        await expect(read(Buffer.from(rtf, 'latin1'), 'application/rtf')).resolves.toBe(
            'Привет, € 5 {net}\n\nSecond\tline',
        );
        await expect(read(Buffer.from('plain'), 'text/rtf')).rejects.toThrow('no RTF document');
    });

    it.each([
        ['application/json; charset=utf-8', '{"tea": 2}', '```json\n{"tea": 2}\n```'],
        ['text/yaml', 'note: "```"', '````yaml\nnote: "```"\n````'],
        ['application/xml', '<menu>\n</menu>', '```xml\n<menu>\n</menu>\n```'],
    ])('keeps %s as it is, in a block', async (type, text, markdown) => {
        await expect(read(Buffer.from(text), type)).resolves.toBe(markdown);
    });

    it('stops unpacking at the limit, and refuses a zip of too many files', async () => {
        const bomb = await zipOf({ 'content.xml': 'x'.repeat(5_000_000), 'a.txt': '' });
        const zip = await ZipFile.open(bomb, { unpackedBytes: 1_000_000, files: 2 });

        await expect(zip.text('content.xml')).rejects.toThrow('too large once it is unpacked');
        await expect(ZipFile.open(bomb, { unpackedBytes: 1, files: 1 })).rejects.toThrow('1 files');
    });

    it('is done quickly with a file that is made to be slow', async () => {
        const hostile = `<!DOCTYPE ${'[]'.repeat(50_000)}`;
        const tags = '<a <b "'.repeat(50_000);
        const file = await zipOf({ 'content.xml': `${tags}${hostile}` });

        const startedAt = Date.now();
        await expect(read(file, ODT)).rejects.toThrow('found no text');
        expect(Date.now() - startedAt).toBeLessThan(5_000);
    });

    it('reads an RTF file with a long run of spaces quickly, and drops them at the end of a line', async () => {
        const spaces = ' '.repeat(200_000);
        const rtf = Buffer.from(`{\\rtf1 Hours${spaces}\\par open${spaces}late}`, 'latin1');

        const startedAt = Date.now();
        const text = await read(rtf, 'application/rtf');
        expect(Date.now() - startedAt).toBeLessThan(5_000);
        expect(text).toBe(`Hours\n\nopen${spaces}late`);
    });

    it('leaves out the raw bytes of an RTF file, and keeps a path that looks like them', async () => {
        const rtf = String.raw`{\rtf1 Scan {\pict\bin3 }}}} in C:\\bin3 tools.}`;
        await expect(read(Buffer.from(rtf, 'latin1'), 'application/rtf')).resolves.toBe(
            String.raw`Scan  in C:\bin3 tools.`,
        );
    });

    it('stops reading an RTF file that goes on far past what a document keeps', async () => {
        const long = Buffer.from(`{\\rtf1 ${'word '.repeat(2_000_000)}}`, 'latin1');
        await expect(read(long, 'application/rtf')).resolves.toContain('<!-- truncated:');

        const nested = Buffer.from(`{\\rtf1 ${'{'.repeat(20_000)}`, 'latin1');
        await expect(read(nested, 'application/rtf')).rejects.toThrow('never end');

        const empty = Buffer.from(`{\\rtf1 ${'{}'.repeat(2_600_000)}}`, 'latin1');
        await expect(read(empty, 'application/rtf')).rejects.toThrow('too many parts');
    });
});
